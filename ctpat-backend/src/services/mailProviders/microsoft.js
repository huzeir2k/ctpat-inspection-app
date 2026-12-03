/**
 * "Connect Outlook": lets a user allow the app to send reports from their own Outlook.com,
 * Hotmail, Live or Microsoft 365 address, through Microsoft Graph over HTTPS.
 * Asks only for Mail.Send (cannot read mail) and User.Read (to learn which account it is).
 */

const { composeMime } = require('../EmailService');
const { createCaller, providerError, formBody } = require('../mailHttp');

// Fixed on purpose. "common" accepts both personal and work/school accounts.
const AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const AUTH_URL = `${AUTHORITY}/authorize`;
const TOKEN_URL = `${AUTHORITY}/token`;
const GRAPH_ME_URL = 'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName';
const GRAPH_SEND_URL = 'https://graph.microsoft.com/v1.0/me/sendMail';
const SCOPES = ['openid', 'email', 'offline_access', 'User.Read', 'Mail.Send'];
const LABEL = 'Microsoft';

// Sign-in errors meaning the user's organisation must approve the app first.
const NEEDS_ADMIN = /AADSTS(65001|90094|90095)/;

const grantsSend = (scope) =>
  String(scope || '')
    .split(' ')
    .some((granted) => /(^|\/)mail\.send$/i.test(granted));

/**
 * @param {{clientId: string, clientSecret: string, fetchImpl?: Function, timeoutMs?: number, now?: Function}} config
 */
const createMicrosoftProvider = ({ clientId, clientSecret, fetchImpl = fetch, timeoutMs = 15000, now = Date.now }) => {
  const call = createCaller({ label: LABEL, fetchImpl, timeoutMs });

  const tokenRequest = (fields) =>
    call('sign-in', TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ client_id: clientId, client_secret: clientSecret, scope: SCOPES.join(' '), ...fields }),
    });

  return {
    id: 'microsoft',
    label: 'Outlook',

    authUrl({ state, codeChallenge, redirectUri, loginHint }) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        response_mode: 'query',
        scope: SCOPES.join(' '),
        prompt: 'select_account',
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        ...(loginHint && { login_hint: loginHint }),
      });
      return `${AUTH_URL}?${params}`;
    },

    async exchangeCode({ code, codeVerifier, redirectUri }) {
      const response = await tokenRequest({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
      });
      if (!response.ok) throw await providerError(LABEL, 'sign-in', response);
      const data = await response.json();

      // Which mailbox this is, asked of Microsoft Graph with the new access token.
      const me = await call('sign-in', GRAPH_ME_URL, { headers: { Authorization: `Bearer ${data.access_token}` } });
      if (!me.ok) throw await providerError(LABEL, 'sign-in', me);
      const profile = await me.json();
      const email = profile.mail || profile.userPrincipalName || null;

      return {
        refreshToken: data.refresh_token,
        email,
        // Microsoft owns these addresses; Graph reports the mailbox's own address.
        emailVerified: Boolean(email),
        canSend: grantsSend(data.scope),
      };
    },

    /**
     * Microsoft replaces the refresh token on every renewal; `onNewRefreshToken` stores the new
     * one so the connection keeps working.
     */
    createTransporter({ refreshToken, onNewRefreshToken = async () => {} }) {
      let currentRefreshToken = refreshToken;
      let accessToken = null;
      let expiresAt = 0;

      const getAccessToken = async () => {
        if (accessToken && now() < expiresAt - 60000) return accessToken;
        const response = await tokenRequest({ grant_type: 'refresh_token', refresh_token: currentRefreshToken });
        if (!response.ok) throw await providerError(LABEL, 'sign-in', response);
        const data = await response.json();
        accessToken = data.access_token;
        expiresAt = now() + (Number(data.expires_in) || 3600) * 1000;
        if (data.refresh_token && data.refresh_token !== currentRefreshToken) {
          currentRefreshToken = data.refresh_token;
          await onNewRefreshToken(data.refresh_token);
        }
        return accessToken;
      };

      return {
        async sendMail(message) {
          const raw = await composeMime(message);
          const token = await getAccessToken();
          // Graph accepts the whole MIME message, base64-encoded, so the report looks the same
          // as from every other sender. It answers 202 with no body and no message id.
          const response = await call('send', GRAPH_SEND_URL, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
            body: raw.toString('base64'),
          });
          if (response.status === 401) accessToken = null;
          if (!response.ok) throw await providerError(LABEL, 'send', response);
          return { messageId: response.headers?.get?.('request-id') || null };
        },
      };
    },

    /** Microsoft has no call to revoke one refresh token; forgetting it is all the app can do. */
    async revoke() {},

    describeCallbackError: (error, description = '') => {
      if (NEEDS_ADMIN.test(description) || error === 'consent_required') return 'needs_admin';
      return error === 'access_denied' ? 'cancelled' : 'error';
    },
  };
};

module.exports = { createMicrosoftProvider };
