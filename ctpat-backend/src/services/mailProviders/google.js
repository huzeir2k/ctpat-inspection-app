/**
 * "Connect Gmail": lets a user allow the app to send reports from their own Gmail or Google
 * Workspace address. Asks only for gmail.send (cannot read or change the mailbox) plus
 * openid/email to learn which account was connected.
 */

const { createGmailApiTransporter } = require('../EmailService');
const { createCaller, providerError, decodeJwtPayload, formBody } = require('../mailHttp');

// Fixed on purpose: configuration can never point the server at another host.
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const SCOPES = ['openid', 'email', SEND_SCOPE];
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const LABEL = 'Google';

/**
 * @param {{clientId: string, clientSecret: string, fetchImpl?: Function, timeoutMs?: number}} config
 */
const createGoogleProvider = ({ clientId, clientSecret, fetchImpl = fetch, timeoutMs = 15000 }) => {
  const call = createCaller({ label: LABEL, fetchImpl, timeoutMs });

  return {
    id: 'google',
    label: 'Gmail',

    authUrl({ state, codeChallenge, redirectUri, loginHint }) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: SCOPES.join(' '),
        access_type: 'offline',
        // Always ask, so Google always returns a refresh token.
        prompt: 'consent',
        include_granted_scopes: 'false',
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        ...(loginHint && { login_hint: loginHint }),
      });
      return `${AUTH_URL}?${params}`;
    },

    /** @returns {Promise<{refreshToken: string, email: string|null, emailVerified: boolean, canSend: boolean}>} */
    async exchangeCode({ code, codeVerifier, redirectUri }) {
      const response = await call('sign-in', TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody({
          grant_type: 'authorization_code',
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
        }),
      });
      if (!response.ok) throw await providerError(LABEL, 'sign-in', response);
      const data = await response.json();

      // Received straight from Google's token endpoint over TLS, so the ID token needs no
      // signature check (OpenID Connect Core 3.1.3.7), but it must be meant for this app.
      const claims = decodeJwtPayload(data.id_token);
      const trusted = claims && claims.aud === clientId && ISSUERS.has(claims.iss);
      return {
        refreshToken: data.refresh_token,
        email: trusted ? claims.email ?? null : null,
        emailVerified: Boolean(trusted && claims.email_verified),
        canSend: String(data.scope || '').split(' ').includes(SEND_SCOPE),
      };
    },

    createTransporter({ refreshToken }) {
      return createGmailApiTransporter({ clientId, clientSecret, refreshToken, fetchImpl, timeoutMs, revokedHint: '' });
    },

    /** Best effort: the token is forgotten either way. */
    async revoke(refreshToken) {
      await call('sign-in', REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody({ token: refreshToken }),
      });
    },

    /** Google answers `access_denied` when the user cancels. */
    describeCallbackError: (error) => (error === 'access_denied' ? 'cancelled' : 'error'),
  };
};

module.exports = { createGoogleProvider, GOOGLE_SEND_SCOPE: SEND_SCOPE };
