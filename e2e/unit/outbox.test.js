/**
 * Unit tests for the outbox rules: what is sent, when to retry, and when to stop and ask the user.
 * The app's TypeScript is compiled on the fly, so the real file is tested, not a copy.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../ctpat-inspection/node_modules/typescript');

const source = fs.readFileSync(path.join(__dirname, '../../ctpat-inspection/app/models/outbox.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const moduleExports = {};
new Function('exports', compiled)(moduleExports);
const { sendItem, classifyFailure, newOutboxId, MAX_EMAIL_ATTEMPTS } = moduleExports;

const ok = (data = {}) => ({ success: true, data });
const fail = (statusCode, message = `HTTP ${statusCode}`) => ({ success: false, error: { statusCode, message } });

/** A fake backend that answers each call with the next queued response and records the calls. */
const fakeApi = ({ create = [], email = [] } = {}) => {
  const calls = [];
  return {
    calls,
    createInspection: async (submission, key) => {
      calls.push(['create', key]);
      return create.shift() ?? ok({ inspectionId: 'insp-1', summaryId: 'SUM-1' });
    },
    sendInspectionEmail: async (inspectionId, recipient) => {
      calls.push(['email', inspectionId, recipient]);
      return email.shift() ?? ok();
    },
  };
};

const queued = (overrides = {}) => ({
  id: 'key-1',
  userId: 'user-1',
  submission: { formId: 'flatbed-6' },
  recipientEmail: '',
  summary: { formId: 'flatbed-6' },
  queuedAt: '2026-11-30T10:00:00.000Z',
  status: 'pending',
  emailAttempts: 0,
  ...overrides,
});

test('no answer, timeouts, rate limits and server errors are retried; 401 waits for sign-in; the rest needs a person', () => {
  for (const code of [0, 408, 429, 500, 502, 503]) assert.equal(classifyFailure(code), 'retry', `status ${code}`);
  assert.equal(classifyFailure(401), 'signed_out');
  for (const code of [400, 403, 404, 413, 422]) assert.equal(classifyFailure(code), 'rejected', `status ${code}`);
});

test('sends with the item id as the idempotency key, then emails', async () => {
  const api = fakeApi();
  const { item, result } = await sendItem(queued({ recipientEmail: 'boss@example.com' }), api);
  assert.equal(result, 'sent');
  assert.deepEqual(api.calls, [['create', 'key-1'], ['email', 'insp-1', 'boss@example.com']]);
  assert.equal(item.inspectionId, 'insp-1');
  assert.equal(item.summaryId, 'SUM-1');
});

test('without a recipient, saving is all there is to do', async () => {
  const api = fakeApi();
  const { result } = await sendItem(queued(), api);
  assert.equal(result, 'sent');
  assert.deepEqual(api.calls, [['create', 'key-1']]);
});

test('no signal: the item stays pending and unchanged apart from the error', async () => {
  const { item, result } = await sendItem(queued(), fakeApi({ create: [fail(0, 'Network request failed')] }));
  assert.equal(result, 'retry');
  assert.equal(item.status, 'pending');
  assert.equal(item.inspectionId, undefined);
  assert.equal(item.lastError, 'Network request failed');
});

test('every retry reuses the same idempotency key, so the server cannot save it twice', async () => {
  const api = fakeApi({ create: [fail(0), fail(503)] });
  let { item } = await sendItem(queued(), api);
  ({ item } = await sendItem(item, api));
  await sendItem(item, api);
  assert.deepEqual(api.calls.map((call) => call[1]), ['key-1', 'key-1', 'key-1']);
});

test('the server refusing the data needs attention instead of retrying forever', async () => {
  const { item, result } = await sendItem(queued(), fakeApi({ create: [fail(400, 'Freight bill is required')] }));
  assert.equal(result, 'rejected');
  assert.equal(item.status, 'needs_attention');
  assert.equal(item.lastError, 'Freight bill is required');
});

test('an expired sign-in keeps the item pending', async () => {
  const { item, result } = await sendItem(queued(), fakeApi({ create: [fail(401)] }));
  assert.equal(result, 'signed_out');
  assert.equal(item.status, 'pending');
});

test('saved but the email failed: the retry only sends the email', async () => {
  const api = fakeApi({ email: [fail(0)] });
  const first = await sendItem(queued({ recipientEmail: 'boss@example.com' }), api);
  assert.equal(first.result, 'retry');
  assert.equal(first.item.inspectionId, 'insp-1', 'the saved inspection is remembered');
  assert.match(first.item.lastError, /^Saved, but the email was not sent/);

  const second = await sendItem(first.item, api);
  assert.equal(second.result, 'sent');
  assert.deepEqual(api.calls.map((call) => call[0]), ['create', 'email', 'email'], 'not created a second time');
});

test('email server errors stop after a few attempts; lost signal and rate limits do not count', async () => {
  const api = fakeApi({ email: [fail(0), fail(429), ...Array(MAX_EMAIL_ATTEMPTS).fill(fail(502))] });
  let item = queued({ recipientEmail: 'boss@example.com' });
  let result;
  for (let i = 0; i < 2; i += 1) ({ item, result } = await sendItem(item, api));
  assert.equal(item.emailAttempts, 0);

  for (let i = 0; i < MAX_EMAIL_ATTEMPTS - 1; i += 1) {
    ({ item, result } = await sendItem(item, api));
    assert.equal(result, 'retry');
  }
  ({ item, result } = await sendItem(item, api));
  assert.equal(result, 'rejected');
  assert.equal(item.status, 'needs_attention');
  assert.equal(item.emailAttempts, MAX_EMAIL_ATTEMPTS);
});

test('a recipient the server does not allow needs attention straight away', async () => {
  const { item, result } = await sendItem(
    queued({ recipientEmail: 'someone@elsewhere.com' }),
    fakeApi({ email: [fail(403, 'Recipient email domain is not allowed')] })
  );
  assert.equal(result, 'rejected');
  assert.equal(item.status, 'needs_attention');
  assert.equal(item.inspectionId, 'insp-1');
});

test('ids are unique and safe to send as a header', () => {
  const ids = new Set(Array.from({ length: 1000 }, () => newOutboxId()));
  assert.equal(ids.size, 1000);
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/);
});

test('the sender the server reports is kept on the sent item', async () => {
  const api = fakeApi({ email: [ok({ sentAs: 'user', from: 'nandu@outlook.com' })] });
  const { item, result } = await sendItem(queued({ recipientEmail: 'dispatch@example.com' }), api);
  assert.equal(result, 'sent');
  assert.equal(item.emailedAs, 'user');
  assert.equal(item.emailedFrom, 'nandu@outlook.com');
  assert.equal(item.connectionProblem, undefined);
});

test('a broken email connection is reported, but the item still counts as sent', async () => {
  const api = fakeApi({ email: [ok({ sentAs: 'app', connectionProblem: true })] });
  const { item, result } = await sendItem(queued({ recipientEmail: 'dispatch@example.com' }), api);
  assert.equal(result, 'sent');
  assert.equal(item.emailedAs, 'app');
  assert.equal(item.connectionProblem, true);
});

test('older servers that do not say who sent the email still work', async () => {
  const api = fakeApi({ email: [ok({ messageId: 'm', recipient: 'x@y.com' })] });
  const { item, result } = await sendItem(queued({ recipientEmail: 'x@y.com' }), api);
  assert.equal(result, 'sent');
  assert.equal(item.emailedAs, undefined);
  assert.equal(item.emailedFrom, undefined);
});
