const test = require('node:test');
const assert = require('node:assert/strict');
const { getForm } = require('../src/forms');
const {
  createGmailApiTransporter,
  createTransporter,
  checkEmailConfig,
  sendInspectionReport,
} = require('../src/services/EmailService');

const SECRETS = { clientId: 'client-id-123', clientSecret: 'client-secret-XYZ', refreshToken: 'refresh-token-ABC' };
const ACCESS_TOKEN = 'access-token-QQQ';

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** A fake fetch that records requests and answers from a list of handlers. */
const fakeFetch = (handlers) => {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const handler = handlers[url];
    if (!handler) throw new Error(`unexpected ${url}`);
    return handler(init, calls);
  };
  return { impl, calls };
};

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

const okGoogle = () =>
  fakeFetch({
    [TOKEN_URL]: () => json(200, { access_token: ACCESS_TOKEN, expires_in: 3599 }),
    [SEND_URL]: () => json(200, { id: 'gmail-msg-1' }),
  });

const inspection = {
  formId: 'flatbed-6',
  summaryId: 'FB-20457',
  createdAt: '2026-10-05T14:30:00Z',
  values: { printName: 'Nandu Pena', date: '10/05/2026', time: '14:30', freightBillNumber: 'FB-1' },
};

const decodeRaw = (call) => Buffer.from(JSON.parse(call.init.body).raw, 'base64url').toString('utf8');

const headerBlock = (raw) => raw.split('\r\n\r\n')[0];

test('gmail-api gets an access token with the refresh token, then sends the raw message', async () => {
  const { impl, calls } = okGoogle();
  const transporter = createGmailApiTransporter({ ...SECRETS, fetchImpl: impl });

  const pdf = Buffer.from('%PDF-1.7 test body');
  const result = await sendInspectionReport({ to: 'dispatch@example.com', form: getForm('flatbed-6'), inspection, pdf, transporter });

  assert.equal(result.messageId, 'gmail-msg-1');
  assert.equal(calls.length, 2);

  const tokenBody = new URLSearchParams(calls[0].init.body);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(tokenBody.get('grant_type'), 'refresh_token');
  assert.equal(tokenBody.get('refresh_token'), SECRETS.refreshToken);
  assert.equal(tokenBody.get('client_id'), SECRETS.clientId);

  assert.equal(calls[1].init.headers.Authorization, `Bearer ${ACCESS_TOKEN}`);
  assert.ok(calls[1].init.signal, 'every request has a time limit');
  const raw = decodeRaw(calls[1]);
  assert.match(raw, /^To: dispatch@example\.com$/m);
  assert.match(raw, /^Subject: CTPAT .*Freight Bill FB-1$/m);
  assert.match(raw, /Content-Type: application\/pdf/);
  assert.ok(raw.includes(pdf.toString('base64')), 'the PDF is attached');
});

test('the access token is reused until it is about to expire', async () => {
  const { impl, calls } = okGoogle();
  let clock = 1_000_000;
  const transporter = createGmailApiTransporter({ ...SECRETS, fetchImpl: impl, now: () => clock });
  const message = { from: 'a@gmail.com', to: 'b@example.com', subject: 's', text: 't' };

  await transporter.sendMail(message);
  await transporter.sendMail(message);
  assert.equal(calls.filter((c) => c.url === TOKEN_URL).length, 1);

  clock += 3599 * 1000 - 30 * 1000; // inside the last minute
  await transporter.sendMail(message);
  assert.equal(calls.filter((c) => c.url === TOKEN_URL).length, 2);
});

test('a revoked refresh token gives a clear message', async () => {
  const { impl } = fakeFetch({
    [TOKEN_URL]: () => json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }),
  });
  const transporter = createGmailApiTransporter({ ...SECRETS, fetchImpl: impl });
  await assert.rejects(transporter.sendMail({ to: 'b@example.com', subject: 's', text: 't' }), /revoked or has expired.*gmail:auth/);
});

test('a refused send reports the status and Google\'s reason', async () => {
  const { impl } = fakeFetch({
    [TOKEN_URL]: () => json(200, { access_token: ACCESS_TOKEN, expires_in: 3599 }),
    [SEND_URL]: () => json(403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Insufficient Permission' } }),
  });
  const transporter = createGmailApiTransporter({ ...SECRETS, fetchImpl: impl });
  await assert.rejects(transporter.sendMail({ to: 'b@example.com', subject: 's', text: 't' }), /HTTP 403.*PERMISSION_DENIED.*Insufficient Permission/);
});

test('a request that hangs is stopped by the time limit', async () => {
  // AbortSignal.timeout does not keep the process alive by itself, so the fake request does.
  const hang = (init) =>
    new Promise((_, reject) => {
      const keepAlive = setTimeout(() => {}, 5000);
      init.signal.addEventListener('abort', () => (clearTimeout(keepAlive), reject(init.signal.reason)));
    });
  const { impl } = fakeFetch({ [TOKEN_URL]: hang });
  const transporter = createGmailApiTransporter({ ...SECRETS, fetchImpl: impl, timeoutMs: 50 });

  const started = Date.now();
  await assert.rejects(transporter.sendMail({ to: 'b@example.com', subject: 's', text: 't' }), /timed out/);
  assert.ok(Date.now() - started < 2000);
});

test('errors never contain the secrets or the access token', async () => {
  const leaky = [
    fakeFetch({ [TOKEN_URL]: () => json(401, { error: 'invalid_client', error_description: 'Unauthorized' }) }),
    fakeFetch({
      [TOKEN_URL]: () => json(200, { access_token: ACCESS_TOKEN, expires_in: 3599 }),
      [SEND_URL]: () => json(500, { error: { status: 'INTERNAL', message: 'Backend Error' } }),
    }),
    fakeFetch({ [TOKEN_URL]: () => { throw new Error('getaddrinfo ENOTFOUND'); } }),
  ];
  for (const { impl } of leaky) {
    const transporter = createGmailApiTransporter({ ...SECRETS, fetchImpl: impl });
    const error = await transporter.sendMail({ to: 'b@example.com', subject: 's', text: 't' }).catch((e) => e);
    const text = `${error.message}\n${error.stack}`;
    for (const secret of [...Object.values(SECRETS), ACCESS_TOKEN]) assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
});

test('line breaks in subject values cannot add headers such as Bcc', async () => {
  const { impl, calls } = okGoogle();
  const transporter = createGmailApiTransporter({ ...SECRETS, fetchImpl: impl });
  const sneaky = { ...inspection, companyName: 'ACME\r\nBcc: victim@example.com' };

  await sendInspectionReport({ to: 'dispatch@example.com', form: getForm('flatbed-6'), inspection: sneaky, pdf: Buffer.from('%PDF-'), transporter });

  const headers = headerBlock(decodeRaw(calls[1]));
  assert.doesNotMatch(headers, /^Bcc:/im);
  assert.doesNotMatch(headers, /victim@example\.com\r\n/);
});

test('EMAIL_PROVIDER=gmail-api picks the Gmail API transporter and needs no SMTP', () => {
  const transporter = createTransporter({
    EMAIL_PROVIDER: 'gmail-api',
    GMAIL_CLIENT_ID: 'x',
    GMAIL_CLIENT_SECRET: 'y',
    GMAIL_REFRESH_TOKEN: 'z',
  });
  assert.equal(typeof transporter.sendMail, 'function');
  assert.equal(transporter.options, undefined, 'not a Nodemailer SMTP transport');
});

test('the SMTP transports give up quickly instead of hanging', () => {
  const transporter = createTransporter({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'mail.example.com' });
  assert.equal(transporter.options.connectionTimeout, 10000);
  assert.equal(transporter.options.socketTimeout, 20000);
});

test('the startup check names missing settings and warns about SMTP in production', () => {
  const partial = checkEmailConfig({ EMAIL_PROVIDER: 'gmail-api', GMAIL_USER: 'app@gmail.com', GMAIL_CLIENT_ID: 'x' });
  assert.deepEqual(partial.missing, ['GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN']);
  assert.equal(partial.sender, 'app@gmail.com');

  const smtp = checkEmailConfig({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'h', NODE_ENV: 'production' });
  assert.match(smtp.warnings.join(), /SMTP ports/);

  const complete = checkEmailConfig({ EMAIL_PROVIDER: 'gmail-api', GMAIL_USER: 'a@gmail.com', GMAIL_CLIENT_ID: 'x', GMAIL_CLIENT_SECRET: 'y', GMAIL_REFRESH_TOKEN: 'z' });
  assert.deepEqual(complete.missing, []);
  assert.ok(!JSON.stringify(complete).includes('"z"'), 'never returns secret values');
});
