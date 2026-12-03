/**
 * CTPAT Inspection Backend - server entry point.
 * Reads configuration, connects to MongoDB, wires the services together and starts listening.
 */

require('dotenv').config();

const { createApp } = require('./app');
const { connectDB } = require('./config/database');
const Inspection = require('./models/Inspection');
const { getForm } = require('./forms');
const PdfFillerService = require('./services/PdfFillerService');
const EmailService = require('./services/EmailService');
const { createStorage } = require('./services/StorageService');
const { createInspectionService } = require('./services/InspectionService');
const { createMailConnectionService, createReturnUrlCheck } = require('./services/MailConnectionService');
const { mailConnectConfig } = require('./services/mailProviders');
const { createProviderDetector } = require('./services/mailProviders/detect');
const { normalizeOrigin } = require('./middleware/cors');

const REQUIRED_IN_PRODUCTION = [
  'MONGODB_URI',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_STORAGE_BUCKET',
  'CORS_ORIGIN',
];

const assertProductionConfig = () => {
  if (process.env.NODE_ENV !== 'production') return;

  const missing = REQUIRED_IN_PRODUCTION.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error('❌ Missing required environment variables:', missing.join(', '));
    process.exit(1);
  }
  if (process.env.CORS_ORIGIN === '*') {
    console.error('❌ CORS_ORIGIN must list specific origins in production, not "*"');
    process.exit(1);
  }
};

const parseList = (value) =>
  (value || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

/** EMAIL_DAILY_LIMIT: emails per 24 hours for the whole server. 0 turns the limit off. */
const emailDailyLimit = () => {
  const raw = process.env.EMAIL_DAILY_LIMIT;
  const value = raw === undefined || raw.trim() === '' ? 200 : Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : 200;
};

const reportEmailConfig = () => {
  const { provider, sender, missing, warnings } = EmailService.checkEmailConfig();
  if (missing.length > 0) {
    console.warn(`⚠️  Email (${provider}) is not set up: missing ${missing.join(', ')}. Emails will fail.`);
  } else {
    console.log(`📧 Email: ${provider} as ${sender}`);
  }
  warnings.forEach((warning) => console.warn(`⚠️  ${warning}`));
};

/** "Connect your mailbox", or null when no provider is switched on. */
const createMailConnections = () => {
  const { providers, cipher, publicBaseUrl, warnings } = mailConnectConfig(process.env, {
    timeoutMs: Number(process.env.EMAIL_TIMEOUT_MS) || undefined,
  });
  warnings.forEach((warning) => console.warn(`⚠️  ${warning}`));
  if (Object.keys(providers).length === 0) return null;

  // Required here, not at the top, so mongoose models are only registered when used.
  const { mongoConnectionStore, mongoStateStore } = require('./models/MailConnection');
  console.log(`📬 Users can connect: ${Object.keys(providers).join(', ')}`);
  return createMailConnectionService({
    providers,
    connections: mongoConnectionStore,
    states: mongoStateStore,
    cipher,
    publicBaseUrl,
    isAllowedReturnUrl: createReturnUrlCheck({
      webOrigins: (process.env.CORS_ORIGIN || '').split(',').map(normalizeOrigin).filter(Boolean),
      production: process.env.NODE_ENV === 'production',
    }),
    detectProvider: createProviderDetector(),
  });
};

const startServer = async () => {
  assertProductionConfig();
  reportEmailConfig();

  const dbConnection = await connectDB();

  const mailConnections = createMailConnections();

  const inspectionService = createInspectionService({
    Inspection,
    storage: createStorage(),
    pdfFiller: PdfFillerService,
    emailer: EmailService,
    getForm,
    allowedEmailDomains: parseList(process.env.EMAIL_ALLOWED_DOMAINS),
    emailDailyLimit: emailDailyLimit(),
    mailConnections,
  });

  const port = process.env.PORT || 3000;
  const server = require('http').createServer(createApp({ inspectionService, mailConnections }));
  server.listen(port, () => {
    console.log(`🚀 CTPAT backend listening on port ${port} (${process.env.NODE_ENV || 'development'})`);
    console.log(`📦 Database: ${dbConnection ? 'MongoDB connected' : 'MongoDB offline'}`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received: closing HTTP server`);
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

startServer().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
