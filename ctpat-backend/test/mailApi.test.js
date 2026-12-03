const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.SUPABASE_JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');
const { createTokenCipher } = require('../src/services/TokenCipher');
const { createMailConnectionService, createReturnUrlCheck } = require('../src/services/MailConnectionService');
const { createFakeConnectionStore, createFakeStateStore } = require('./helpers/fakes');

const USER_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const TOKEN = jwt.sign({ sub: USER_ID, email: 'alice@gmail.com', aud: 'authenticated' }, process.env.SUPABASE_JWT_SECRET, { algorithm: 'HS256' });

const provider = {
  authUrl: ({ state }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
  exchangeCode: async () => ({ refreshToken: 'rt', email: 'alice@gmail.com', emailVerified: true, canSend: true }),
  createTransporter: () => ({ sendMail: async () => ({}) }),
  revoke: async () => {},
  describeCallbackError: () => 'cancelled',
};

const start = async (mailConnections) => {
  const server = createApp({ inspectionService: {}, mailConnections }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, { token, body } = {}) =>
    fetch(base + path, {
      method,
      redirect: 'manual',
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  return { call, close: () => server.close() };
};

test('with the feature off, the mail routes do not exist (the app hides the section)', async (t) => {
  const { call, close } = await start(null);
  t.after(close);
  assert.equal((await call('GET', '/api/mail/connection', { token: TOKEN })).status, 404);
  assert.equal((await call('GET', '/mail/google/callback?state=x&code=y')).status, 404);
});

test('connect flow over HTTP: sign-in required, callback redirects only with a valid state', async (t) => {
  const service = createMailConnectionService({
    providers: { google: provider },
    connections: createFakeConnectionStore(),
    states: createFakeStateStore(),
    cipher: createTokenCipher(crypto.randomBytes(32).toString('base64')),
    publicBaseUrl: 'https://api.example.com',
    isAllowedReturnUrl: createReturnUrlCheck({ production: true }),
    detectProvider: async () => 'google',
    logger: { error() {} },
  });
  const { call, close } = await start(service);
  t.after(close);

  assert.equal((await call('GET', '/api/mail/connection')).status, 401);
  assert.equal((await call('POST', '/api/mail/google/start', { body: { returnUrl: 'ctpatinspection://mail-connected' } })).status, 401);

  const status = await (await call('GET', '/api/mail/connection', { token: TOKEN })).json();
  assert.equal(status.data.suggested, 'google');
  assert.equal(status.data.connection, null);

  assert.equal((await call('POST', '/api/mail/google/start', { token: TOKEN, body: { returnUrl: 'https://evil.example' } })).status, 400);
  assert.equal((await call('POST', '/api/mail/nope/start', { token: TOKEN, body: { returnUrl: 'ctpatinspection://mail-connected' } })).status, 404);

  const started = await (await call('POST', '/api/mail/google/start', { token: TOKEN, body: { returnUrl: 'ctpatinspection://mail-connected' } })).json();
  const state = new URL(started.data.url).searchParams.get('state');

  const bad = await call('GET', '/mail/google/callback?state=forged&code=x');
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /expired or was already used/);

  const ok = await call('GET', `/mail/google/callback?state=${encodeURIComponent(state)}&code=x`);
  assert.equal(ok.status, 302);
  assert.equal(ok.headers.get('location'), 'ctpatinspection://mail-connected?status=connected&provider=google');
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(ok.headers.get('referrer-policy'), 'no-referrer');

  const after = await (await call('GET', '/api/mail/connection', { token: TOKEN })).json();
  assert.deepEqual(after.data.connection, { provider: 'google', email: 'alice@gmail.com', status: 'active' });

  assert.equal((await call('DELETE', '/api/mail/connection', { token: TOKEN })).status, 200);
  assert.equal((await (await call('GET', '/api/mail/connection', { token: TOKEN })).json()).data.connection, null);
});
