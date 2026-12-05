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
const { sendItem, classifyFailure, newOutboxId, releaseSavedItems } = moduleExports;

const ok = (data = {}) => ({ success: true, data });
const fail = (statusCode, message = `HTTP ${statusCode}`) => ({ success: false, error: { statusCode, message } });

/** A fake backend that answers each call with the next queued response and records the calls. */
const fakeApi = ({ create = [] } = {}) => {
  const calls = [];
  return {
    calls,
    createInspection: async (submission, key) => {
      calls.push(['create', key]);
      return create.shift() ?? ok({ inspectionId: 'insp-1', summaryId: 'SUM-1' });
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

test('sends with the item id as the idempotency key; saving is all there is to do', async () => {
  const api = fakeApi();
  const { item, result } = await sendItem(queued(), api);
  assert.equal(result, 'sent');
  assert.deepEqual(api.calls, [['create', 'key-1']]);
  assert.equal(item.inspectionId, 'insp-1');
  assert.equal(item.summaryId, 'SUM-1');
});

test('the server is never asked to email, even for items queued with a recipient by older versions', async () => {
  const api = fakeApi();
  const { result } = await sendItem(queued({ recipientEmail: 'boss@example.com' }), api);
  assert.equal(result, 'sent');
  assert.deepEqual(api.calls, [['create', 'key-1']]);
});

test('an item already saved on the server is finished without calling it again', async () => {
  const api = fakeApi();
  const { result } = await sendItem(queued({ inspectionId: 'insp-9', summaryId: 'S-9', recipientEmail: 'boss@example.com' }), api);
  assert.equal(result, 'sent');
  assert.deepEqual(api.calls, []);
});

test('saved items stuck waiting for a server email are released; refused ones still need a person', () => {
  const stuck = queued({ id: 'a', inspectionId: 'insp-1', status: 'needs_attention', lastError: 'Saved, but the email was not sent: timeout' });
  const refused = queued({ id: 'b', status: 'needs_attention', lastError: 'Freight bill is required' });
  const [released, kept] = releaseSavedItems([stuck, refused]);
  assert.equal(released.status, 'pending');
  assert.equal(released.lastError, undefined);
  assert.deepEqual(kept, refused);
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

test('ids are unique and safe to send as a header', () => {
  const ids = new Set(Array.from({ length: 1000 }, () => newOutboxId()));
  assert.equal(ids.size, 1000);
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/);
});
