const express = require('express');
const { asyncHandler } = require('../middleware/errorHandler');
const { createRateLimiter } = require('../middleware/rateLimit');

const PROVIDER_ID = /^[a-z]{1,20}$/;

/**
 * Signed-in routes for connecting the user's own mailbox. Mounted under /api/mail.
 * @param {ReturnType<import('../services/MailConnectionService').createMailConnectionService>} service
 */
const createMailRouter = (service) => {
  const router = express.Router();

  const startLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    maxRequests: 10,
    keyGenerator: (req) => req.user.id,
    message: 'Too many connection attempts, please try again later',
  });

  router.get(
    '/connection',
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      res.json({ success: true, data: await service.status(req.user) });
    })
  );

  router.post(
    '/:provider/start',
    startLimiter,
    asyncHandler(async (req, res) => {
      const provider = PROVIDER_ID.test(req.params.provider) ? req.params.provider : '';
      const url = await service.start(req.user, provider, req.body?.returnUrl);
      res.set('Cache-Control', 'private, no-store');
      res.json({ success: true, data: { url } });
    })
  );

  router.delete(
    '/connection',
    asyncHandler(async (req, res) => {
      await service.disconnect(req.user.id);
      res.json({ success: true, data: { connection: null } });
    })
  );

  return router;
};

/**
 * Where Google or Microsoft send the browser back after the user allowed (or refused) access.
 * Public (the provider cannot send the user's app token): it does nothing without a valid,
 * unused state that this server handed out. Mounted under /mail.
 */
const createMailCallbackRouter = (service) => {
  const router = express.Router();

  router.get(
    '/:provider/callback',
    asyncHandler(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const provider = PROVIDER_ID.test(req.params.provider) ? req.params.provider : '';
      const { redirect } = await service.finish(provider, req.query);
      if (!redirect) {
        res
          .status(400)
          .type('text/plain')
          .send('This sign-in link has expired or was already used. Go back to the app and try again.');
        return;
      }
      res.redirect(302, redirect);
    })
  );

  return router;
};

module.exports = { createMailRouter, createMailCallbackRouter };
