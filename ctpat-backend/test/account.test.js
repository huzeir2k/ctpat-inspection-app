const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUPABASE_JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.NODE_ENV = 'test';

const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');
const { sendPasswordChangedNotice } = require('../src/services/EmailService');

const tokenFor = (sub, email = `${sub}@example.com`) =>
  jwt.sign({ sub, email, aud: 'authenticated' }, process.env.SUPABASE_JWT_SECRET, { algorithm: 'HS256' });

const startServer = (account) => {
  const server = createApp({ inspectionService: {}, account }).listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const post = (path, token) =>
    fetch(baseUrl + path, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { post, close: () => server.close() };
};

test('password-changed tells the signed-in user and the admin', async (t) => {
  const calls = [];
  const emailer = {
    sendPasswordChangedNotice: async (args) => {
      calls.push(args);
      return { recipients: [args.userEmail, args.adminEmail] };
    },
  };
  const { post, close } = startServer({ emailer, adminEmail: 'admin@example.com' });
  t.after(close);

  assert.equal((await post('/api/account/password-changed')).status, 401, 'needs a sign-in');

  const response = await post('/api/account/password-changed', tokenFor('user-1', 'driver@example.com'));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { notified: 2 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].userEmail, 'driver@example.com', 'the email comes from the verified token, not the request');
  assert.equal(calls[0].adminEmail, 'admin@example.com');
  assert.ok(calls[0].changedAt instanceof Date);
});

test('password-changed is limited per user', async (t) => {
  const emailer = { sendPasswordChangedNotice: async ({ userEmail }) => ({ recipients: [userEmail] }) };
  const { post, close } = startServer({ emailer });
  t.after(close);

  const token = tokenFor('user-2');
  for (let i = 0; i < 5; i += 1) assert.equal((await post('/api/account/password-changed', token)).status, 200);
  assert.equal((await post('/api/account/password-changed', token)).status, 429);
  assert.equal((await post('/api/account/password-changed', tokenFor('user-3'))).status, 200, 'other users are not affected');
});

test('a mail failure is reported as 502 without details', async (t) => {
  const emailer = {
    sendPasswordChangedNotice: async () => {
      throw new Error('SMTP auth failed for secret-user');
    },
  };
  const { post, close } = startServer({ emailer, logger: { error() {} } });
  t.after(close);

  const response = await post('/api/account/password-changed', tokenFor('user-4'));
  assert.equal(response.status, 502);
  assert.doesNotMatch(JSON.stringify(await response.json()), /secret-user/);
});

test('the notice goes to the user, and to the admin when one is set', async () => {
  const sent = [];
  const transporter = { sendMail: async (mail) => sent.push(mail) };
  const changedAt = new Date('2026-11-30T12:00:00Z');

  const both = await sendPasswordChangedNotice({ userEmail: 'driver@example.com', adminEmail: 'admin@example.com', changedAt, transporter });
  assert.deepEqual(both.recipients, ['driver@example.com', 'admin@example.com']);
  assert.equal(sent[0].to, 'driver@example.com');
  assert.match(sent[0].text, /If you did not/);
  assert.equal(sent[1].to, 'admin@example.com');
  assert.match(sent[1].subject, /driver@example\.com/);

  sent.length = 0;
  const userOnly = await sendPasswordChangedNotice({ userEmail: 'driver@example.com', changedAt, transporter });
  assert.deepEqual(userOnly.recipients, ['driver@example.com']);
  assert.equal(sent.length, 1);

  sent.length = 0;
  await sendPasswordChangedNotice({ userEmail: 'Admin@Example.com', adminEmail: 'admin@example.com', changedAt, transporter });
  assert.equal(sent.length, 1, 'an admin changing their own password gets one email, not two');
});

test('user input in the notice is escaped', async () => {
  const sent = [];
  await sendPasswordChangedNotice({
    userEmail: '<b>x</b>@example.com',
    changedAt: new Date(),
    transporter: { sendMail: async (mail) => sent.push(mail) },
  });
  assert.doesNotMatch(sent[0].html, /<b>x<\/b>/);
});
