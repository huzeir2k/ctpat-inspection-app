const express = require('express');
const { APIError, asyncHandler } = require('../middleware/errorHandler');
const { createRateLimiter } = require('../middleware/rateLimit');

/**
 * Account events the app reports after Supabase has done the actual work.
 *
 * Supabase changes the password itself (the backend never sees it); the app then calls
 * POST /api/account/password-changed so the owner and the administrator are told.
 * Anyone signed in can call it for their own account only, so the worst misuse is a few
 * extra emails to themselves and the administrator; the per-user limit keeps that small.
 *
 * @param {{emailer: {sendPasswordChangedNotice: Function}, adminEmail?: string, logger?: {error: Function}}} options
 */
const createAccountRouter = ({ emailer, adminEmail, logger = console }) => {
  const router = express.Router();

  const noticeLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    maxRequests: 5,
    keyGenerator: (req) => req.user.id,
    message: 'Too many password notifications, please try again later',
  });

  router.post(
    '/password-changed',
    noticeLimiter,
    asyncHandler(async (req, res) => {
      if (!req.user.email) throw new APIError('This account has no email address', 400);

      let result;
      try {
        result = await emailer.sendPasswordChangedNotice({
          userEmail: req.user.email,
          adminEmail,
          changedAt: new Date(),
        });
      } catch (error) {
        logger.error('Password change notice failed:', error.message);
        throw new APIError('The notification could not be sent. Please try again later.', 502);
      }
      res.json({ success: true, data: { notified: result.recipients.length } });
    })
  );

  return router;
};

module.exports = { createAccountRouter };
