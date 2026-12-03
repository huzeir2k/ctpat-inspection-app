const test = require('node:test');
const assert = require('node:assert/strict');
const { getForm } = require('../src/forms');
const PdfFillerService = require('../src/services/PdfFillerService');
const { createInspectionService } = require('../src/services/InspectionService');
const { sampleSubmission } = require('../scripts/sampleData');
const { createFakeInspectionModel, createFakeStorage } = require('./helpers/fakes');

const ALICE = 'aaaaaaaa-0000-4000-8000-000000000001';
const BOB = 'bbbbbbbb-0000-4000-8000-000000000002';

const setup = (overrides = {}) => {
  const Inspection = createFakeInspectionModel();
  const storage = createFakeStorage();
  const sent = [];
  const emailer = { sendInspectionReport: async (args) => { sent.push(args); return { messageId: 'm1', recipient: args.to }; } };
  const service = createInspectionService({
    Inspection,
    storage,
    pdfFiller: PdfFillerService,
    emailer,
    getForm,
    logger: { error() {} },
    ...overrides,
  });
  return { service, Inspection, storage, sent };
};

const body = (formId = 'container-7-8') => sampleSubmission(getForm(formId));

test('create renders a PDF, stores it privately and saves the record', async () => {
  const { service, Inspection, storage } = setup();
  const { inspection, isDuplicate } = await service.create(ALICE, body());

  assert.equal(isDuplicate, false);
  assert.equal(inspection.createdBy, ALICE);
  assert.equal(inspection.formId, 'container-7-8');
  assert.equal(inspection.summaryId, 'MSKU1234567');
  assert.equal(inspection.checklist.length, 8);
  assert.equal(inspection.values.printName, 'Nandu Peña');
  assert.equal(inspection.values.inspectorSignature, undefined, 'signatures are not stored with the answers');
  assert.ok(inspection.signatures.inspectorSignature);

  assert.ok(inspection.pdfStoragePath.startsWith(`inspections/${ALICE}/`));
  assert.equal(storage.files.get(inspection.pdfStoragePath).subarray(0, 5).toString(), '%PDF-');
  assert.equal(Inspection.store.length, 1);
});

test('forms without a vehicle number are identified by their seal number', async () => {
  const { service } = setup();
  const { inspection } = await service.create(ALICE, body('cargo-van-7-8'));
  assert.equal(inspection.summaryId, 'SL-7788123');
});

test('invalid submissions are rejected before anything is stored', async () => {
  const { service, storage, Inspection } = setup();
  const bad = body();
  bad.values.sealNumber = '';
  await assert.rejects(service.create(ALICE, bad), { statusCode: 400 });
  await assert.rejects(service.create(ALICE, { ...body(), formId: 'nope' }), { statusCode: 400 });
  await assert.rejects(service.create(ALICE, undefined), { statusCode: 400 });
  assert.equal(storage.files.size, 0);
  assert.equal(Inspection.store.length, 0);
});

test('the same idempotency key returns the original record', async () => {
  const { service, Inspection } = setup();
  const first = await service.create(ALICE, body(), 'key-12345678');
  const second = await service.create(ALICE, body(), 'key-12345678');

  assert.equal(second.isDuplicate, true);
  assert.equal(second.inspection.inspectionId, first.inspection.inspectionId);
  assert.equal(Inspection.store.length, 1);
});

test('idempotency keys are private to each user', async () => {
  const { service, Inspection } = setup();
  await service.create(ALICE, body(), 'shared-key-1');
  const bobs = await service.create(BOB, body(), 'shared-key-1');
  assert.equal(bobs.isDuplicate, false);
  assert.equal(Inspection.store.length, 2);
});

test('a failed database save removes the stored PDF', async () => {
  const { service, storage, Inspection } = setup();
  Inspection.create = async () => { throw new Error('db down'); };
  await assert.rejects(service.create(ALICE, body()), /db down/);
  assert.equal(storage.files.size, 0);
});

test('a storage failure stops the save', async () => {
  const { service, storage, Inspection } = setup();
  storage.failNextSave = true;
  await assert.rejects(service.create(ALICE, body()), /storage down/);
  assert.equal(Inspection.store.length, 0);
});

test('users only ever see their own inspections', async () => {
  const { service } = setup();
  const alices = (await service.create(ALICE, body())).inspection;
  await service.create(BOB, body('flatbed-6'));

  const list = await service.list(ALICE, { page: 1, limit: 20 });
  assert.equal(list.pagination.total, 1);
  assert.equal(list.inspections[0].inspectionId, alices.inspectionId);
  assert.equal(list.inspections[0].signatures, undefined);

  await assert.rejects(service.get(BOB, alices.inspectionId), { statusCode: 404 });
  await assert.rejects(service.getPdf(BOB, alices.inspectionId), { statusCode: 404 });
  await assert.rejects(service.remove(BOB, alices.inspectionId), { statusCode: 404 });
  await assert.rejects(service.sendEmail(BOB, alices.inspectionId, 'a@b.com'), { statusCode: 404 });
  assert.equal((await service.stats(BOB)).total, 1);
  assert.equal((await service.stats(ALICE)).total, 1);

  assert.ok(await service.get(ALICE, alices.inspectionId));
});

test('list can be filtered by form and paginated', async () => {
  const { service } = setup();
  await service.create(ALICE, body('container-7-8'));
  await service.create(ALICE, body('flatbed-6'));
  await service.create(ALICE, body('flatbed-6'));

  assert.equal((await service.list(ALICE, { page: 1, limit: 20, formId: 'flatbed-6' })).pagination.total, 2);
  const page2 = await service.list(ALICE, { page: 2, limit: 2 });
  assert.equal(page2.inspections.length, 1);
  assert.equal(page2.pagination.pages, 2);
});

test('remove deletes the record and its PDF', async () => {
  const { service, storage, Inspection } = setup();
  const { inspection } = await service.create(ALICE, body());
  await service.remove(ALICE, inspection.inspectionId);
  assert.equal(Inspection.store.length, 0);
  assert.equal(storage.files.size, 0);
});

test('email sends the stored PDF to the recipient and is audited', async () => {
  const { service, sent, Inspection } = setup();
  const { inspection } = await service.create(ALICE, body());
  await service.sendEmail(ALICE, inspection.inspectionId, 'dispatch@example.com', 'alice@outlook.com');

  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'dispatch@example.com');
  assert.equal(sent[0].senderEmail, 'alice@outlook.com', 'the signed-in user is passed on for Reply-To and Cc');
  assert.equal(sent[0].pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(Inspection.store[0].auditLog.at(-1).action, 'emailed');
});

test('email honours the allowed-domain list', async () => {
  const { service, sent } = setup({ allowedEmailDomains: ['company.com'] });
  const { inspection } = await service.create(ALICE, body());

  await assert.rejects(service.sendEmail(ALICE, inspection.inspectionId, 'x@evil.com'), { statusCode: 403 });
  await service.sendEmail(ALICE, inspection.inspectionId, 'x@company.com');
  assert.equal(sent.length, 1);
});

test('an email failure is reported without internal details', async () => {
  const emailer = { sendInspectionReport: async () => { throw new Error('smtp password wrong for host x'); } };
  const { service } = setup({ emailer });
  const { inspection } = await service.create(ALICE, body());
  await assert.rejects(service.sendEmail(ALICE, inspection.inspectionId, 'a@b.com'), (error) => {
    assert.equal(error.statusCode, 502);
    assert.ok(!/password|host/.test(error.message));
    return true;
  });
});

test('the server-wide daily email limit answers 429 and sends nothing more', async () => {
  // Counts "emailed" audit entries since the cutoff, as the MongoDB aggregation does.
  const cutoffs = [];
  const countEmailsSince = async (since) => {
    cutoffs.push(since);
    return Inspection.store.flatMap((d) => d.auditLog).filter((e) => e.action === 'emailed' && e.at >= since).length;
  };
  const clock = new Date('2026-12-02T12:00:00Z');
  const { service, sent, Inspection } = setup({ emailDailyLimit: 2, countEmailsSince: (s) => countEmailsSince(s), now: () => clock });
  const { inspection } = await service.create(ALICE, body());

  await service.sendEmail(ALICE, inspection.inspectionId, 'a@b.com');
  await service.sendEmail(ALICE, inspection.inspectionId, 'c@d.com');
  await assert.rejects(service.sendEmail(ALICE, inspection.inspectionId, 'e@f.com'), { statusCode: 429 });

  assert.equal(sent.length, 2);
  assert.equal(cutoffs[0].toISOString(), '2026-12-01T12:00:00.000Z', 'counts the last 24 hours');
});

test('a daily limit of 0 means no limit', async () => {
  const { service, sent } = setup({ emailDailyLimit: 0, countEmailsSince: async () => 1e9 });
  const { inspection } = await service.create(ALICE, body());
  await service.sendEmail(ALICE, inspection.inspectionId, 'a@b.com');
  assert.equal(sent.length, 1);
});

/** A stand-in for MailConnectionService with one connected user. */
const fakeConnections = ({ sendMail = async () => ({ messageId: 'own' }), email = 'alice@gmail.com' } = {}) => {
  const state = { status: 'active', used: 0 };
  return {
    state,
    senderFor: async () => (state.status === 'active' ? { transporter: { sendMail }, email, provider: 'google' } : null),
    markRevoked: async () => { state.status = 'revoked'; },
    markUsed: async () => { state.used += 1; },
  };
};

test('a connected user sends from their own mailbox, without Reply-To or the app account', async () => {
  const mailConnections = fakeConnections();
  const { service, sent, Inspection } = setup({ mailConnections });
  const { inspection } = await service.create(ALICE, body());

  const result = await service.sendEmail(ALICE, inspection.inspectionId, 'dispatch@example.com', 'alice@gmail.com');

  assert.equal(result.sentAs, 'user');
  assert.equal(result.from, 'alice@gmail.com');
  assert.equal(sent[0].sendAsUser, 'alice@gmail.com');
  assert.equal(typeof sent[0].transporter.sendMail, 'function', "the user's own transporter is used");
  assert.equal(Inspection.store[0].auditLog.at(-1).via, 'user');
  assert.equal(mailConnections.state.used, 1);
});

test('a withdrawn permission falls back to the app account once and asks to reconnect', async () => {
  const refusal = Object.assign(new Error('Google sign-in failed: revoked'), { step: 'sign-in', status: 400 });
  const mailConnections = fakeConnections();
  const calls = [];
  const emailer = {
    sendInspectionReport: async (args) => {
      calls.push(args);
      if (args.sendAsUser) throw refusal;
      return { messageId: 'app', recipient: args.to };
    },
  };
  const { service, Inspection } = setup({ mailConnections, emailer });
  const { inspection } = await service.create(ALICE, body());

  const result = await service.sendEmail(ALICE, inspection.inspectionId, 'dispatch@example.com', 'alice@gmail.com');

  assert.equal(result.sentAs, 'app');
  assert.equal(result.connectionProblem, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].senderEmail, 'alice@gmail.com', 'the fallback keeps Reply-To/Cc to the user');
  assert.equal(mailConnections.state.status, 'revoked');
  assert.equal(Inspection.store[0].auditLog.filter((e) => e.action === 'emailed').length, 1);
  assert.equal(Inspection.store[0].auditLog.at(-1).via, 'app');
});

test('an uncertain failure from the user\'s mailbox is not resent from the app account', async () => {
  for (const uncertain of [{ step: 'send', status: 0 }, { step: 'send', status: 500 }, { step: 'sign-in', status: 429 }]) {
    const mailConnections = fakeConnections();
    const calls = [];
    const emailer = {
      sendInspectionReport: async (args) => {
        calls.push(args);
        throw Object.assign(new Error('timed out'), uncertain);
      },
    };
    const { service } = setup({ mailConnections, emailer });
    const { inspection } = await service.create(ALICE, body());

    await assert.rejects(service.sendEmail(ALICE, inspection.inspectionId, 'a@b.com', 'alice@gmail.com'), { statusCode: 502 });
    assert.equal(calls.length, 1, 'no second send that could duplicate the email');
    assert.equal(mailConnections.state.status, 'active', 'the connection is kept');
  }
});

test('sends from users\' own mailboxes do not use up the app account\'s daily limit', async () => {
  const mailConnections = fakeConnections();
  const { service, sent } = setup({ mailConnections, emailDailyLimit: 1, countEmailsSince: async () => 5 });
  const { inspection } = await service.create(ALICE, body());
  await service.sendEmail(ALICE, inspection.inspectionId, 'a@b.com', 'alice@gmail.com');
  assert.equal(sent.length, 1);

  mailConnections.state.status = 'revoked';
  await assert.rejects(service.sendEmail(ALICE, inspection.inspectionId, 'a@b.com', 'alice@gmail.com'), { statusCode: 429 });
});

test('if the connection cannot be loaded, the app account sends as before', async () => {
  const mailConnections = { senderFor: async () => { throw new Error('db down'); } };
  const { service, sent } = setup({ mailConnections });
  const { inspection } = await service.create(ALICE, body());
  const result = await service.sendEmail(ALICE, inspection.inspectionId, 'a@b.com', 'alice@gmail.com');
  assert.equal(result.sentAs, 'app');
  assert.equal(sent[0].sendAsUser, undefined);
});

test('preview accepts partial data and stores nothing', async () => {
  const { service, storage, Inspection } = setup();
  const pdf = await service.preview({ formId: 'flatbed-6', templateVersion: getForm('flatbed-6').version, checklist: { 'deck-floor': true }, values: {} });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(storage.files.size + Inspection.store.length, 0);
});
