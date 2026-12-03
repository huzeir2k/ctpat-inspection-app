/**
 * Reads which "connect your mailbox" providers are switched on. Each is off unless its flag and
 * all its settings are present, so a missing or wrong setting never breaks sending: users just
 * keep sending from the app's account.
 */

const { createTokenCipher } = require('../TokenCipher');
const { createGoogleProvider } = require('./google');
const { createMicrosoftProvider } = require('./microsoft');

const PROVIDERS = {
  google: {
    flag: 'MAIL_CONNECT_GOOGLE',
    settings: ['GOOGLE_CONNECT_CLIENT_ID', 'GOOGLE_CONNECT_CLIENT_SECRET'],
    create: (env, options) =>
      createGoogleProvider({ clientId: env.GOOGLE_CONNECT_CLIENT_ID, clientSecret: env.GOOGLE_CONNECT_CLIENT_SECRET, ...options }),
  },
  microsoft: {
    flag: 'MAIL_CONNECT_MICROSOFT',
    settings: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'],
    create: (env, options) =>
      createMicrosoftProvider({ clientId: env.MICROSOFT_CLIENT_ID, clientSecret: env.MICROSOFT_CLIENT_SECRET, ...options }),
  },
};

const SHARED_SETTINGS = ['MAIL_TOKEN_KEY', 'PUBLIC_BASE_URL'];

/**
 * @returns {{providers: Record<string, object>, cipher: object|null, publicBaseUrl: string|null, warnings: string[]}}
 *   Never includes setting values in warnings.
 */
const mailConnectConfig = (env = process.env, { fetchImpl, timeoutMs } = {}) => {
  const warnings = [];
  const requested = Object.keys(PROVIDERS).filter((id) => env[PROVIDERS[id].flag] === 'true');
  const none = { providers: {}, cipher: null, publicBaseUrl: null, warnings };
  if (requested.length === 0) return none;

  const missingShared = SHARED_SETTINGS.filter((name) => !env[name]);
  if (missingShared.length > 0) {
    warnings.push(`Connect-your-mailbox is off: missing ${missingShared.join(', ')}.`);
    return none;
  }

  let cipher;
  try {
    cipher = createTokenCipher(env.MAIL_TOKEN_KEY);
  } catch (error) {
    warnings.push(`Connect-your-mailbox is off: ${error.message}.`);
    return none;
  }

  let publicBaseUrl;
  try {
    const url = new URL(env.PUBLIC_BASE_URL);
    if (url.protocol !== 'https:' && env.NODE_ENV === 'production') throw new Error('must start with https://');
    publicBaseUrl = url.origin;
  } catch (error) {
    warnings.push(`Connect-your-mailbox is off: PUBLIC_BASE_URL ${error.message.includes('https') ? error.message : 'is not a valid address'}.`);
    return none;
  }

  const providers = {};
  for (const id of requested) {
    const missing = PROVIDERS[id].settings.filter((name) => !env[name]);
    if (missing.length > 0) {
      warnings.push(`Connect ${id} is off: missing ${missing.join(', ')}.`);
      continue;
    }
    providers[id] = PROVIDERS[id].create(env, { ...(fetchImpl && { fetchImpl }), ...(timeoutMs && { timeoutMs }) });
  }
  return { providers, cipher, publicBaseUrl, warnings };
};

module.exports = { mailConnectConfig };
