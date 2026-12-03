const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createTokenCipher } = require('../src/services/TokenCipher');
const { createMailConnectionService, createReturnUrlCheck } = require('../src/services/MailConnectionService');
const { mailConnectConfig } = require('../src/services/mailProviders');
const { createProviderDetector } = require('../src/services/mailProviders/detect');
const { connectionRejected } = require('../src/services/mailHttp');
const { createFakeConnectionStore, createFakeStateStore } = require('./helpers/fakes');

const KEY = crypto.randomBytes(32).toString('base64');
const ALICE = { id: 'aaaaaaaa-0000-4000-8000-000000000001', email: 'Alice@Gmail.com' };
const BOB = { id: 'bbbbbbbb-0000-4000-8000-000000000002', email: 'bob@outlook.com' };
const RETURN = 'ctpatinspection://mail-connected';

/** A provider whose answers each test decides. Records what the service asked of it. */
const fakeProvider = (id, overrides = {}) => {
  const calls = { exchange: [], revoked: [], transporters: [] };
  return {
    calls,
    id,
    authUrl: ({ state, codeChallenge, redirectUri, loginHint }) =>
      `https://provider.example/auth?${new URLSearchParams({ state, codeChallenge, redirectUri, loginHint })}`,
    exchangeCode: async (args) => {
      calls.exchange.push(args);
      return { refreshToken: `rt-${id}`, email: 'alice@gmail.com', emailVerified: true, canSend: true, ...overrides.grant };
    },
    createTransporter: (args) => {
      calls.transporters.push(args);
      return { sendMail: async () => ({ messageId: 'own-1' }), args };
    },
    revoke: async (token) => calls.revoked.push(token),
    describeCallbackError: (error) => (error === 'access_denied' ? 'cancelled' : 'error'),
    ...overrides.provider,
  };
};

const setup = ({ providers = { google: fakeProvider('google') }, clock = new Date('2026-12-03T10:00:00Z') } = {}) => {
  const connections = createFakeConnectionStore();
  const states = createFakeStateStore();
  const time = { now: clock };
  const errors = [];
  const service = createMailConnectionService({
    providers,
    connections,
    states,
    cipher: createTokenCipher(KEY),
    publicBaseUrl: 'https://api.example.com/',
    isAllowedReturnUrl: createReturnUrlCheck({ webOrigins: ['https://app.example.com'], production: true }),
    detectProvider: async () => 'google',
    logger: { error: (...args) => errors.push(args.join(' ')) },
    now: () => time.now,
  });
  return { service, connections, states, providers, time, errors };
};

/** Starts a connection and returns the state the provider would send back. */
const begin = async (service, user = ALICE, provider = 'google') => {
  const url = new URL(await service.start(user, provider, RETURN));
  return url.searchParams;
};

test('the token cipher round-trips and refuses another user, another key or tampering', () => {
  const cipher = createTokenCipher(KEY);
  const stored = cipher.encrypt('secret-refresh-token', ALICE.id);
  assert.ok(!stored.includes('secret-refresh-token'));
  assert.equal(cipher.decrypt(stored, ALICE.id), 'secret-refresh-token');
  assert.throws(() => cipher.decrypt(stored, BOB.id));
  assert.throws(() => createTokenCipher(crypto.randomBytes(32).toString('base64')).decrypt(stored, ALICE.id));
  const parts = stored.split(':');
  parts[3] = Buffer.from('tampered').toString('base64');
  assert.throws(() => cipher.decrypt(parts.join(':'), ALICE.id));
  assert.throws(() => createTokenCipher('too-short'), /32 random bytes/);
});

test('connecting stores only an encrypted token and sends the browser back to the app', async () => {
  const { service, connections, providers } = setup();
  const params = await begin(service);
  assert.equal(params.get('redirectUri'), 'https://api.example.com/mail/google/callback');
  assert.equal(params.get('loginHint'), ALICE.email);

  const { redirect, status } = await service.finish('google', { state: params.get('state'), code: 'abc' });
  assert.equal(status, 'connected');
  assert.equal(redirect, `${RETURN}?status=connected&provider=google`);

  // PKCE: the verifier sent at exchange matches the challenge in the sign-in link.
  const { codeVerifier } = providers.google.calls.exchange[0];
  assert.equal(crypto.createHash('sha256').update(codeVerifier).digest('base64url'), params.get('codeChallenge'));

  const row = connections.rows.get(ALICE.id);
  assert.equal(row.email, 'alice@gmail.com');
  assert.equal(row.status, 'active');
  assert.ok(!JSON.stringify(row).includes('rt-google'), 'the refresh token is never stored in the clear');
});

test('a state works once, expires after 10 minutes, and is only stored hashed', async () => {
  const { service, states, time } = setup();
  const params = await begin(service);
  assert.ok(![...states.rows.keys()].includes(params.get('state')));

  assert.equal((await service.finish('google', { state: params.get('state'), code: 'x' })).status, 'connected');
  assert.deepEqual(await service.finish('google', { state: params.get('state'), code: 'x' }), { redirect: null, status: 'expired' });

  const late = await begin(service);
  time.now = new Date(time.now.getTime() + 11 * 60 * 1000);
  assert.equal((await service.finish('google', { state: late.get('state'), code: 'x' })).redirect, null);

  assert.equal((await service.finish('google', { code: 'x' })).redirect, null, 'no state: nothing happens');
  assert.equal((await service.finish('google', { state: 'made-up', code: 'x' })).redirect, null);
});

test('a state started for one provider cannot be finished by another', async () => {
  const { service } = setup({ providers: { google: fakeProvider('google'), microsoft: fakeProvider('microsoft') } });
  const params = await begin(service, ALICE, 'google');
  assert.equal((await service.finish('microsoft', { state: params.get('state'), code: 'x' })).redirect, null);
});

test('a different account than the sign-in is refused and nothing is stored or revoked', async () => {
  const google = fakeProvider('google', { grant: { email: 'someone.else@gmail.com' } });
  const { service, connections } = setup({ providers: { google } });
  const params = await begin(service);
  const { redirect, status } = await service.finish('google', { state: params.get('state'), code: 'x' });

  assert.equal(status, 'mismatch');
  assert.match(redirect, /status=mismatch/);
  assert.equal(connections.rows.size, 0);
  assert.deepEqual(google.calls.revoked, [], "revoking could break that account's own connection");
});

test('an unverified address or a missing send permission is refused', async () => {
  for (const [grant, expected] of [
    [{ emailVerified: false }, 'mismatch'],
    [{ canSend: false }, 'no_permission'],
    [{ refreshToken: undefined }, 'error'],
  ]) {
    const { service, connections } = setup({ providers: { google: fakeProvider('google', { grant }) } });
    const params = await begin(service);
    assert.equal((await service.finish('google', { state: params.get('state'), code: 'x' })).status, expected);
    assert.equal(connections.rows.size, 0);
  }
});

test('cancelling or a provider error returns to the app without changes', async () => {
  const { service, connections } = setup();
  const params = await begin(service);
  const { redirect } = await service.finish('google', { state: params.get('state'), error: 'access_denied' });
  assert.equal(redirect, `${RETURN}?status=cancelled&provider=google`);
  assert.equal(connections.rows.size, 0);
});

test('a failed code exchange is logged without secrets and returns "error"', async () => {
  const google = fakeProvider('google', { provider: { exchangeCode: async () => { throw new Error('Google sign-in failed (HTTP 400): invalid_grant'); } } });
  const { service, errors } = setup({ providers: { google } });
  const params = await begin(service);
  assert.equal((await service.finish('google', { state: params.get('state'), code: 'secret-code' })).status, 'error');
  assert.ok(!errors.join().includes('secret-code'));
});

test('start refuses unknown providers, accounts without email, and return addresses outside the allowlist', async () => {
  const { service } = setup();
  await assert.rejects(service.start(ALICE, 'microsoft', RETURN), { statusCode: 404 });
  await assert.rejects(service.start(ALICE, '__proto__', RETURN), { statusCode: 404 });
  await assert.rejects(service.start({ id: 'x' }, 'google', RETURN), { statusCode: 400 });
  for (const bad of ['https://evil.example/steal', 'javascript:alert(1)', 'http://app.example.com', 'exp://192.168.1.2:8081', 'not a url', undefined]) {
    await assert.rejects(service.start(ALICE, 'google', bad), { statusCode: 400 }, String(bad));
  }
  await service.start(ALICE, 'google', 'https://app.example.com/mail-connected');
});

test('the return-address allowlist accepts Expo Go and localhost only outside production', () => {
  const dev = createReturnUrlCheck({ webOrigins: [], production: false });
  assert.ok(dev('exp://192.168.1.2:8081/--/mail-connected'));
  assert.ok(dev('http://localhost:8081/mail-connected'));
  assert.ok(!dev('https://user:pass@localhost/x'));
  const prod = createReturnUrlCheck({ webOrigins: [], production: true });
  assert.ok(!prod('exp://192.168.1.2:8081/--/mail-connected'));
  assert.ok(!prod('http://localhost:8081/mail-connected'));
  assert.ok(prod('ctpatinspection://mail-connected'));
});

test('status shows the connection without any token', async () => {
  const { service } = setup();
  assert.deepEqual(await service.status(ALICE), { available: true, providers: ['google'], suggested: 'google', connection: null });
  const params = await begin(service);
  await service.finish('google', { state: params.get('state'), code: 'x' });
  const status = await service.status(ALICE);
  assert.deepEqual(status.connection, { provider: 'google', email: 'alice@gmail.com', status: 'active' });
  assert.ok(!JSON.stringify(status).includes('rt-google'));
});

test('senderFor gives the user\'s own transporter, cached, and nothing for revoked or switched-off providers', async () => {
  const { service, providers, connections } = setup();
  assert.equal(await service.senderFor(ALICE.id), null);

  const params = await begin(service);
  await service.finish('google', { state: params.get('state'), code: 'x' });
  const sender = await service.senderFor(ALICE.id);
  assert.equal(sender.email, 'alice@gmail.com');
  assert.equal(sender.transporter.args.refreshToken, 'rt-google');
  await service.senderFor(ALICE.id);
  assert.equal(providers.google.calls.transporters.length, 1, 'cached');

  await service.markRevoked(ALICE.id);
  assert.equal(connections.rows.get(ALICE.id).status, 'revoked');
  assert.equal(await service.senderFor(ALICE.id), null);

  connections.rows.set(BOB.id, { ...connections.rows.get(ALICE.id), userId: BOB.id, provider: 'microsoft', status: 'active' });
  assert.equal(await service.senderFor(BOB.id), null, 'microsoft is not switched on');
});

test('a token that cannot be decrypted (key changed) is marked for reconnection', async () => {
  const { service, connections } = setup();
  connections.rows.set(ALICE.id, {
    userId: ALICE.id,
    provider: 'google',
    email: 'alice@gmail.com',
    status: 'active',
    encryptedRefreshToken: createTokenCipher(crypto.randomBytes(32).toString('base64')).encrypt('x', ALICE.id),
  });
  assert.equal(await service.senderFor(ALICE.id), null);
  assert.equal(connections.rows.get(ALICE.id).status, 'revoked');
});

test('a renewed refresh token (Microsoft) is saved encrypted', async () => {
  const microsoft = fakeProvider('microsoft', { grant: { email: 'bob@outlook.com' } });
  const { service, connections } = setup({ providers: { microsoft } });
  const params = await begin(service, BOB, 'microsoft');
  await service.finish('microsoft', { state: params.get('state'), code: 'x' });

  const sender = await service.senderFor(BOB.id);
  await sender.transporter.args.onNewRefreshToken('rt-renewed');
  const stored = connections.rows.get(BOB.id).encryptedRefreshToken;
  assert.equal(createTokenCipher(KEY).decrypt(stored, BOB.id), 'rt-renewed');
  await service.senderFor(BOB.id);
  assert.equal(microsoft.calls.transporters.length, 1, 'the renewed token does not force a new transporter');
});

test('disconnect revokes at the provider and forgets the connection', async () => {
  const { service, connections, providers } = setup();
  const params = await begin(service);
  await service.finish('google', { state: params.get('state'), code: 'x' });
  await service.disconnect(ALICE.id);
  assert.equal(connections.rows.size, 0);
  assert.deepEqual(providers.google.calls.revoked, ['rt-google']);
  assert.equal(await service.senderFor(ALICE.id), null);
  await service.disconnect(ALICE.id); // nothing to do: no error
});

test('reconnecting the same provider does not revoke the new grant; switching provider revokes the old one', async () => {
  const google = fakeProvider('google');
  const microsoft = fakeProvider('microsoft');
  const { service } = setup({ providers: { google, microsoft } });

  for (let i = 0; i < 2; i += 1) {
    const params = await begin(service);
    await service.finish('google', { state: params.get('state'), code: 'x' });
  }
  assert.deepEqual(google.calls.revoked, []);

  const params = await begin(service, ALICE, 'microsoft');
  await service.finish('microsoft', { state: params.get('state'), code: 'x' });
  assert.deepEqual(google.calls.revoked, ['rt-google']);
});

test('only refusals of the permission itself count as "certainly not sent"', () => {
  assert.ok(connectionRejected({ step: 'sign-in', status: 400 }));
  assert.ok(connectionRejected({ step: 'sign-in', status: 401 }));
  assert.ok(connectionRejected({ step: 'send', status: 401 }));
  assert.ok(connectionRejected({ step: 'send', status: 403 }));
  assert.ok(!connectionRejected({ step: 'sign-in', status: 0 }), 'timeout');
  assert.ok(!connectionRejected({ step: 'sign-in', status: 429 }));
  assert.ok(!connectionRejected({ step: 'send', status: 500 }));
  assert.ok(!connectionRejected({ step: 'send', status: 0 }));
  assert.ok(!connectionRejected({ step: 'send', status: 400 }));
  assert.ok(!connectionRejected(new Error('plain')));
});

test('provider detection: known domains, MX records, and lookup failures', async () => {
  const mx = {
    'acme.com': [{ exchange: 'aspmx.l.google.com' }],
    'contoso.com': [{ exchange: 'contoso-com.mail.protection.outlook.com.' }],
    'yahoo.com': [{ exchange: 'mta5.am0.yahoodns.net' }],
  };
  let lookups = 0;
  const detect = createProviderDetector({
    resolveMx: async (domain) => {
      lookups += 1;
      if (!mx[domain]) throw new Error('ENOTFOUND');
      return mx[domain];
    },
  });
  assert.equal(await detect('a@gmail.com'), 'google');
  assert.equal(await detect('a@Hotmail.co.uk'), 'microsoft');
  assert.equal(await detect('a@live.com'), 'microsoft');
  assert.equal(lookups, 0, 'known domains need no lookup');
  assert.equal(await detect('a@acme.com'), 'google');
  assert.equal(await detect('a@contoso.com'), 'microsoft');
  assert.equal(await detect('a@yahoo.com'), 'other');
  assert.equal(await detect('a@nowhere.invalid'), 'unknown');
  await detect('b@acme.com');
  assert.equal(lookups, 4, 'results are cached per domain');
  assert.equal(await detect(''), 'unknown');

  const slow = createProviderDetector({ resolveMx: () => new Promise(() => {}), timeoutMs: 20 });
  assert.equal(await slow('a@slow.example'), 'unknown');
});

test('configuration: everything off by default; a provider turns on only with all its settings', () => {
  const base = { MAIL_TOKEN_KEY: KEY, PUBLIC_BASE_URL: 'https://api.example.com', NODE_ENV: 'production' };
  assert.deepEqual(Object.keys(mailConnectConfig({}).providers), []);
  assert.deepEqual(Object.keys(mailConnectConfig({ ...base, GOOGLE_CONNECT_CLIENT_ID: 'x', GOOGLE_CONNECT_CLIENT_SECRET: 'y' }).providers), [], 'flag required');

  const google = mailConnectConfig({ ...base, MAIL_CONNECT_GOOGLE: 'true', GOOGLE_CONNECT_CLIENT_ID: 'x', GOOGLE_CONNECT_CLIENT_SECRET: 'y', MAIL_CONNECT_MICROSOFT: 'true' });
  assert.deepEqual(Object.keys(google.providers), ['google']);
  assert.match(google.warnings.join(), /microsoft is off: missing MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET/);

  const badKey = mailConnectConfig({ ...base, MAIL_TOKEN_KEY: 'short', MAIL_CONNECT_GOOGLE: 'true', GOOGLE_CONNECT_CLIENT_ID: 'x', GOOGLE_CONNECT_CLIENT_SECRET: 'y' });
  assert.deepEqual(Object.keys(badKey.providers), []);
  assert.ok(!badKey.warnings.join().includes('short'), 'never prints setting values');

  const http = mailConnectConfig({ ...base, PUBLIC_BASE_URL: 'http://api.example.com', MAIL_CONNECT_GOOGLE: 'true', GOOGLE_CONNECT_CLIENT_ID: 'x', GOOGLE_CONNECT_CLIENT_SECRET: 'y' });
  assert.deepEqual(Object.keys(http.providers), [], 'production callbacks must use https');
});
