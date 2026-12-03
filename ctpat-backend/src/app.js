/**
 * Express application. Built by a function (no side effects on require) so
 * tests can create it with fake dependencies.
 */

const express = require('express');
const helmet = require('helmet');
const corsMiddleware = require('./middleware/cors');
const { errorHandler } = require('./middleware/errorHandler');
const { authMiddleware } = require('./middleware/auth');
const { createRateLimiter } = require('./middleware/rateLimit');
const { createInspectionRouter } = require('./routes/inspections');
const { createAccountRouter } = require('./routes/account');
const { createMailRouter, createMailCallbackRouter } = require('./routes/mail');
const EmailService = require('./services/EmailService');

// Two signature images (<= 600 KB of base64 each) plus form answers fit comfortably.
const JSON_BODY_LIMIT = '2mb';

/**
 * @param {object} deps
 * @param {object} deps.inspectionService
 * @param {object} [deps.account] who sends account notices; defaults to the real mailer and
 *   the ADMIN_NOTIFY_EMAIL environment variable.
 * @param {object} [deps.mailConnections] "connect your mailbox"; leave out when it is switched off
 *   (its routes then answer 404, which the app reads as "not available").
 */
const createApp = ({
  inspectionService,
  account = { emailer: EmailService, adminEmail: process.env.ADMIN_NOTIFY_EMAIL },
  mailConnections = null,
}) => {
  const app = express();

  // Behind a reverse proxy (e.g. Render) req.ip would otherwise be the proxy's address.
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? (process.env.NODE_ENV === 'production' ? 1 : 0)));

  app.use(helmet());
  app.use(corsMiddleware);
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 300 }));

  // /health is for Render's own checks. The app asks /api/status instead: ad blockers often
  // block addresses containing "health", which made the app wrongly report it was offline.
  const status = (req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() });
  app.get('/health', status);
  app.get('/api/status', status);

  // Google and Microsoft send the browser back here; it cannot carry the app's sign-in token.
  if (mailConnections) app.use('/mail', createMailCallbackRouter(mailConnections));

  // Everything under /api needs a valid Supabase-issued access token.
  app.use('/api', authMiddleware);
  app.use('/api/inspections', createInspectionRouter(inspectionService));
  app.use('/api/account', createAccountRouter(account));
  if (mailConnections) app.use('/api/mail', createMailRouter(mailConnections));

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: { message: `Route not found: ${req.method} ${req.path}`, statusCode: 404 },
    });
  });

  app.use(errorHandler);
  return app;
};

module.exports = { createApp };
