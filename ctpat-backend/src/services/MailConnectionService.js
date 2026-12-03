/**
 * Mail connections: a user allows the app to send reports from their own mailbox (Gmail or
 * Outlook), once. After that, reports they send come from their own address.
 *
 * Rules that keep this safe:
 * - The connected mailbox must be the address the user is signed in with; anything else is
 *   discarded without being stored.
 * - Refresh tokens are stored only encrypted, bound to the user id.
 * - Each sign-in uses a random, single-use, short-lived state tied to the user who started it,
 *   plus PKCE, so a provider's answer cannot be replayed or attached to another account.
 * - The browser is only ever sent back to a return URL that passed the allowlist.
 */

const crypto = require('node:crypto');
const { APIError } = require('../middleware/errorHandler');

const STATE_TTL_MS = 10 * 60 * 1000;

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('base64url');
const randomToken = () => crypto.randomBytes(32).toString('base64url');
const sameAddress = (a, b) => Boolean(a && b) && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

const withParams = (url, params) => {
  const target = new URL(url);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return target.toString();
};

/**
 * @param {object} deps
 * @param {Record<string, object>} deps.providers enabled providers by id ('google', 'microsoft')
 * @param {object} deps.connections store: get, save, update, remove
 * @param {object} deps.states store: put, take
 * @param {{encrypt: Function, decrypt: Function}} deps.cipher
 * @param {string} deps.publicBaseUrl where the providers send the browser back to (this server)
 * @param {(url: string) => boolean} deps.isAllowedReturnUrl
 * @param {(email: string) => Promise<string>} deps.detectProvider
 */
const createMailConnectionService = ({
  providers,
  connections,
  states,
  cipher,
  publicBaseUrl,
  isAllowedReturnUrl,
  detectProvider,
  logger = console,
  now = () => new Date(),
}) => {
  const transporters = new Map();
  const callbackUrl = (providerId) => `${publicBaseUrl.replace(/\/+$/, '')}/mail/${providerId}/callback`;

  const providerOrFail = (providerId) => {
    const provider = Object.hasOwn(providers, providerId) ? providers[providerId] : null;
    if (!provider) throw new APIError('This email provider is not available', 404);
    return provider;
  };

  const revokeQuietly = (provider, refreshToken) =>
    provider.revoke(refreshToken).catch((error) => logger.error('Could not revoke mail permission:', error.message));

  const forget = (userId) => transporters.delete(userId);

  return {
    providerIds: () => Object.keys(providers),

    /** What Settings shows. Never includes tokens. */
    async status(user) {
      const connection = await connections.get(user.id);
      return {
        available: true,
        providers: Object.keys(providers),
        suggested: user.email ? await detectProvider(user.email) : 'unknown',
        connection: connection
          ? { provider: connection.provider, email: connection.email, status: connection.status }
          : null,
      };
    },

    /** @returns {Promise<string>} the provider's sign-in address, for the app to open */
    async start(user, providerId, returnUrl) {
      const provider = providerOrFail(providerId);
      if (!user.email) throw new APIError('This account has no email address', 400);
      if (typeof returnUrl !== 'string' || !isAllowedReturnUrl(returnUrl)) {
        throw new APIError('Return address is not allowed', 400);
      }

      const state = randomToken();
      const verifier = randomToken();
      await states.put({
        stateHash: sha256(state),
        userId: user.id,
        userEmail: user.email,
        provider: providerId,
        encryptedVerifier: cipher.encrypt(verifier, user.id),
        returnUrl,
        expiresAt: new Date(now().getTime() + STATE_TTL_MS),
      });

      return provider.authUrl({
        state,
        codeChallenge: sha256(verifier),
        redirectUri: callbackUrl(providerId),
        loginHint: user.email,
      });
    },

    /**
     * Handles the provider sending the browser back.
     * @returns {Promise<{redirect: string|null, status: string}>} redirect is null when the
     *   state is missing, used or expired: then nothing was changed and there is nowhere safe to go.
     */
    async finish(providerId, query) {
      const provider = Object.hasOwn(providers, providerId) ? providers[providerId] : null;
      const state = typeof query.state === 'string' ? query.state : '';
      const pending = provider && state ? await states.take(sha256(state), now()) : null;
      if (!pending || pending.provider !== providerId) return { redirect: null, status: 'expired' };

      const back = (status) => ({ redirect: withParams(pending.returnUrl, { status, provider: providerId }), status });

      if (query.error || typeof query.code !== 'string') {
        return back(provider.describeCallbackError(String(query.error || ''), String(query.error_description || '')));
      }

      let granted;
      try {
        granted = await provider.exchangeCode({
          code: query.code,
          codeVerifier: cipher.decrypt(pending.encryptedVerifier, pending.userId),
          redirectUri: callbackUrl(providerId),
        });
      } catch (error) {
        logger.error(`Mail connection (${providerId}) failed:`, error.message);
        return back('error');
      }

      if (!granted.refreshToken) {
        logger.error(`Mail connection (${providerId}) returned no refresh token`);
        return back('error');
      }
      // Refused grants are discarded, not revoked: revoking removes the app's whole grant for
      // that account, which could break a connection that account already has.
      if (!granted.canSend) return back('no_permission');
      if (!granted.emailVerified || !sameAddress(granted.email, pending.userEmail)) return back('mismatch');

      const previous = await connections.get(pending.userId);
      await connections.save({
        userId: pending.userId,
        provider: providerId,
        email: granted.email.trim().toLowerCase(),
        encryptedRefreshToken: cipher.encrypt(granted.refreshToken, pending.userId),
        status: 'active',
        connectedAt: now(),
      });
      forget(pending.userId);

      // A different provider's old permission is no longer needed. The same provider's is left
      // alone: revoking it would revoke the grant the new token belongs to.
      if (previous && previous.provider !== providerId && Object.hasOwn(providers, previous.provider)) {
        try {
          await revokeQuietly(providers[previous.provider], cipher.decrypt(previous.encryptedRefreshToken, pending.userId));
        } catch {
          // Unreadable old token: nothing to revoke.
        }
      }
      return back('connected');
    },

    async disconnect(userId) {
      const connection = await connections.get(userId);
      if (!connection) return;
      await connections.remove(userId);
      forget(userId);
      const provider = Object.hasOwn(providers, connection.provider) ? providers[connection.provider] : null;
      if (!provider) return;
      try {
        await revokeQuietly(provider, cipher.decrypt(connection.encryptedRefreshToken, userId));
      } catch {
        // Unreadable token: nothing to revoke.
      }
    },

    /**
     * The user's own sender, or null if they have none that can be used right now.
     * @returns {Promise<{transporter: object, email: string, provider: string}|null>}
     */
    async senderFor(userId) {
      const connection = await connections.get(userId);
      if (!connection || connection.status !== 'active') return null;
      const provider = Object.hasOwn(providers, connection.provider) ? providers[connection.provider] : null;
      if (!provider) return null; // Provider switched off: fall back to the app account.

      const cached = transporters.get(userId);
      if (cached && cached.key === connection.encryptedRefreshToken) {
        return { transporter: cached.transporter, email: connection.email, provider: connection.provider };
      }

      let refreshToken;
      try {
        refreshToken = cipher.decrypt(connection.encryptedRefreshToken, userId);
      } catch {
        // MAIL_TOKEN_KEY changed: the user has to connect again.
        logger.error('Stored mail permission cannot be decrypted; marking it for reconnection');
        await connections.update(userId, { status: 'revoked' });
        return null;
      }

      const entry = { key: connection.encryptedRefreshToken, transporter: null };
      entry.transporter = provider.createTransporter({
        refreshToken,
        onNewRefreshToken: async (next) => {
          const encrypted = cipher.encrypt(next, userId);
          entry.key = encrypted;
          await connections
            .update(userId, { encryptedRefreshToken: encrypted })
            .catch((error) => logger.error('Could not save the renewed mail permission:', error.message));
        },
      });
      transporters.set(userId, entry);
      return { transporter: entry.transporter, email: connection.email, provider: connection.provider };
    },

    async markRevoked(userId) {
      forget(userId);
      await connections.update(userId, { status: 'revoked' });
    },

    async markUsed(userId) {
      await connections.update(userId, { lastUsedAt: now() }).catch(() => {});
    },
  };
};

/**
 * Where the browser may be sent back to after connecting: the app's own link scheme, the
 * website(s) allowed by CORS, and Expo Go links outside production.
 */
const createReturnUrlCheck = ({ appScheme = 'ctpatinspection', webOrigins = [], production = true }) => (value) => {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol === `${appScheme}:`) return true;
  if (!production && (url.protocol === 'exp:' || url.protocol === 'exps:')) return true;
  if (url.protocol === 'https:' || (!production && url.protocol === 'http:')) {
    if (url.username || url.password) return false;
    if (!production && ['localhost', '127.0.0.1'].includes(url.hostname)) return true;
    return webOrigins.includes(url.origin);
  }
  return false;
};

module.exports = { createMailConnectionService, createReturnUrlCheck };
