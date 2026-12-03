const test = require('node:test');
const assert = require('node:assert/strict');
const { createGoogleProvider } = require('../src/services/mailProviders/google');
const { createMicrosoftProvider } = require('../src/services/mailProviders/microsoft');

const CLIENT = { clientId: 'client-id-1', clientSecret: 'client-secret-SSS' };
const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const json = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
});

const fakeFetch = (routes) => {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url, init });
    const key = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!key) throw new Error(`unexpected ${url}`);
    return routes[key](init, calls);
  };
  return { impl, calls };
};

const message = { from: 'alice@gmail.com', to: 'dispatch@example.com', subject: 'Report', text: 'hi' };

// ---------- Google ----------

const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';

test('google: sign-in link asks only for send + identity, with PKCE and the user as hint', () => {
  const google = createGoogleProvider(CLIENT);
  const url = new URL(google.authUrl({ state: 's1', codeChallenge: 'c1', redirectUri: 'https://api.example.com/mail/google/callback', loginHint: 'a@gmail.com' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('scope'), 'openid email https://www.googleapis.com/auth/gmail.send');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('login_hint'), 'a@gmail.com');
  assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
});

test('google: exchange reads the account from an ID token meant for this app', async () => {
  const { impl, calls } = fakeFetch({
    [GOOGLE_TOKEN]: () =>
      json(200, {
        refresh_token: 'rt-1',
        scope: 'openid https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email',
        id_token: jwt({ iss: 'https://accounts.google.com', aud: 'client-id-1', email: 'a@gmail.com', email_verified: true }),
      }),
  });
  const google = createGoogleProvider({ ...CLIENT, fetchImpl: impl });
  const granted = await google.exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'r' });
  assert.deepEqual(granted, { refreshToken: 'rt-1', email: 'a@gmail.com', emailVerified: true, canSend: true });
  const body = new URLSearchParams(calls[0].init.body);
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code_verifier'), 'v');
});

test('google: an ID token for another app, or without the send scope, is not trusted', async () => {
  const answer = (claims, scope) =>
    createGoogleProvider({
      ...CLIENT,
      fetchImpl: fakeFetch({ [GOOGLE_TOKEN]: () => json(200, { refresh_token: 'r', scope, id_token: jwt(claims) }) }).impl,
    }).exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'r' });

  const otherApp = await answer({ iss: 'https://accounts.google.com', aud: 'someone-else', email: 'a@gmail.com', email_verified: true }, 'https://www.googleapis.com/auth/gmail.send');
  assert.equal(otherApp.email, null);
  assert.equal(otherApp.emailVerified, false);

  const noSend = await answer({ iss: 'https://accounts.google.com', aud: 'client-id-1', email: 'a@gmail.com', email_verified: true }, 'openid email');
  assert.equal(noSend.canSend, false);
});

test('google: the user transporter sends with the user\'s token and never leaks secrets in errors', async () => {
  const { impl } = fakeFetch({ [GOOGLE_TOKEN]: () => json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }) });
  const google = createGoogleProvider({ ...CLIENT, fetchImpl: impl });
  const error = await google.createTransporter({ refreshToken: 'user-refresh-RRR' }).sendMail(message).catch((e) => e);
  assert.equal(error.step, 'sign-in');
  assert.equal(error.status, 400);
  assert.doesNotMatch(error.message, /gmail:auth/, 'the app-account hint is not shown for user connections');
  for (const secret of ['user-refresh-RRR', CLIENT.clientSecret]) assert.ok(!`${error.message}${error.stack}`.includes(secret));
});

test('google: revoke posts the token to Google', async () => {
  const { impl, calls } = fakeFetch({ 'https://oauth2.googleapis.com/revoke': () => json(200, {}) });
  await createGoogleProvider({ ...CLIENT, fetchImpl: impl }).revoke('rt-9');
  assert.equal(new URLSearchParams(calls[0].init.body).get('token'), 'rt-9');
});

// ---------- Microsoft ----------

const MS_TOKEN = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH_ME = 'https://graph.microsoft.com/v1.0/me';
const GRAPH_SEND = 'https://graph.microsoft.com/v1.0/me/sendMail';

test('microsoft: sign-in link uses the common authority with Mail.Send, User.Read and offline access', () => {
  const ms = createMicrosoftProvider(CLIENT);
  const url = new URL(ms.authUrl({ state: 's', codeChallenge: 'c', redirectUri: 'https://api.example.com/mail/microsoft/callback', loginHint: 'b@outlook.com' }));
  assert.equal(url.origin + url.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  assert.deepEqual(url.searchParams.get('scope').split(' ').sort(), ['Mail.Send', 'User.Read', 'email', 'offline_access', 'openid']);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('response_mode'), 'query');
});

test('microsoft: exchange asks Graph which mailbox it is', async () => {
  const { impl, calls } = fakeFetch({
    [MS_TOKEN]: () => json(200, { access_token: 'at', refresh_token: 'rt', scope: 'https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read' }),
    [GRAPH_ME]: () => json(200, { mail: null, userPrincipalName: 'bob@outlook.com' }),
  });
  const granted = await createMicrosoftProvider({ ...CLIENT, fetchImpl: impl }).exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'r' });
  assert.deepEqual(granted, { refreshToken: 'rt', email: 'bob@outlook.com', emailVerified: true, canSend: true });
  assert.equal(calls[1].init.headers.Authorization, 'Bearer at');
});

test('microsoft: a grant without Mail.Send cannot send', async () => {
  const { impl } = fakeFetch({
    [MS_TOKEN]: () => json(200, { access_token: 'at', refresh_token: 'rt', scope: 'User.Read openid' }),
    [GRAPH_ME]: () => json(200, { mail: 'bob@outlook.com' }),
  });
  const granted = await createMicrosoftProvider({ ...CLIENT, fetchImpl: impl }).exchangeCode({ code: 'c', codeVerifier: 'v', redirectUri: 'r' });
  assert.equal(granted.canSend, false);
});

test('microsoft: sends the MIME message through Graph and saves the rotated refresh token', async () => {
  const saved = [];
  const { impl, calls } = fakeFetch({
    [MS_TOKEN]: () => json(200, { access_token: 'at-1', refresh_token: 'rt-2', expires_in: 3600 }),
    [GRAPH_SEND]: () => json(202, null, { 'request-id': 'req-1' }),
  });
  const transporter = createMicrosoftProvider({ ...CLIENT, fetchImpl: impl }).createTransporter({
    refreshToken: 'rt-1',
    onNewRefreshToken: async (token) => saved.push(token),
  });
  const result = await transporter.sendMail({ ...message, attachments: [{ filename: 'r.pdf', content: Buffer.from('%PDF-1') }] });

  assert.equal(result.messageId, 'req-1');
  assert.deepEqual(saved, ['rt-2']);
  assert.equal(new URLSearchParams(calls[0].init.body).get('refresh_token'), 'rt-1');
  const send = calls[1];
  assert.equal(send.init.headers['Content-Type'], 'text/plain');
  const mime = Buffer.from(send.init.body, 'base64').toString('utf8');
  assert.match(mime, /^To: dispatch@example\.com$/m);
  assert.ok(mime.includes(Buffer.from('%PDF-1').toString('base64')));

  await transporter.sendMail(message);
  assert.equal(calls.filter((c) => c.url === MS_TOKEN).length, 1, 'access token reused');
});

test('microsoft: a refused send is tagged so the caller can tell it was not sent', async () => {
  const { impl } = fakeFetch({
    [MS_TOKEN]: () => json(200, { access_token: 'at', expires_in: 3600 }),
    [GRAPH_SEND]: () => json(403, { error: { code: 'ErrorAccessDenied', message: 'Access is denied.' } }),
  });
  const error = await createMicrosoftProvider({ ...CLIENT, fetchImpl: impl }).createTransporter({ refreshToken: 'rt' }).sendMail(message).catch((e) => e);
  assert.equal(error.step, 'send');
  assert.equal(error.status, 403);
  assert.match(error.message, /ErrorAccessDenied/);
});

test('microsoft: organisations that need admin approval are recognised', () => {
  const ms = createMicrosoftProvider(CLIENT);
  assert.equal(ms.describeCallbackError('access_denied', 'AADSTS90094: Admin approval required'), 'needs_admin');
  assert.equal(ms.describeCallbackError('invalid_client', 'AADSTS65001: The user or administrator has not consented'), 'needs_admin');
  assert.equal(ms.describeCallbackError('access_denied', 'AADSTS65004: User declined to consent'), 'cancelled');
  assert.equal(ms.describeCallbackError('server_error', ''), 'error');
});
