const test = require('node:test');
const assert = require('node:assert/strict');
const { getForm } = require('../src/forms');
const { sendInspectionReport, pdfFileName, senderHeaders } = require('../src/services/EmailService');

const inspection = (values = {}) => ({
  formId: 'flatbed-6',
  summaryId: 'FB-20457',
  createdAt: '2026-10-05T14:30:00Z',
  values: { printName: 'Nandu Pena', date: '10/05/2026', time: '14:30', ...values },
});

test('the freight bill number appears in the file name, subject and body', async () => {
  let sent;
  const transporter = { sendMail: async (message) => ((sent = message), { messageId: 'x' }) };
  const record = inspection({ freightBillNumber: 'FB-0012345' });

  await sendInspectionReport({ to: 'a@b.com', form: getForm('flatbed-6'), inspection: record, pdf: Buffer.from('%PDF-'), transporter });

  assert.match(sent.subject, /Freight Bill FB-0012345/);
  assert.match(sent.text, /Freight Bill: FB-0012345/);
  assert.equal(sent.attachments[0].filename, 'CTPAT_flatbed-6_FB-FB-0012345_FB-20457_2026-10-05.pdf');
});

test('file names stay safe even for unusual freight bill numbers', () => {
  const name = pdfFileName(inspection({ freightBillNumber: 'a/b c.d' }));
  assert.match(name, /^[A-Za-z0-9._-]+$/);
});

test('records saved before the freight bill existed still produce a file name and email', async () => {
  assert.equal(pdfFileName(inspection()), 'CTPAT_flatbed-6_FB-20457_2026-10-05.pdf');

  let sent;
  const transporter = { sendMail: async (message) => ((sent = message), { messageId: 'x' }) };
  await sendInspectionReport({ to: 'a@b.com', form: getForm('flatbed-6'), inspection: inspection(), pdf: Buffer.from('%PDF-'), transporter });
  assert.match(sent.subject, /FB-20457$/);
});

test('the company name, when given, leads the subject and the summary', async () => {
  let sent;
  const transporter = { sendMail: async (message) => ((sent = message), { messageId: 'x' }) };
  const record = { ...inspection({ freightBillNumber: 'FB-1' }), companyName: 'ACME <Trucking>' };

  await sendInspectionReport({ to: 'a@b.com', form: getForm('flatbed-6'), inspection: record, pdf: Buffer.from('%PDF-'), transporter });

  assert.match(sent.subject, /^ACME <Trucking> - CTPAT .* Freight Bill FB-1$/);
  assert.match(sent.text, /Company: ACME <Trucking>/);
  assert.match(sent.html, /ACME &lt;Trucking&gt;/, 'escaped in the HTML body');
});

test('the report shows the inspector by name and replies go to the signed-in user', async () => {
  let sent;
  const transporter = { sendMail: async (message) => ((sent = message), { messageId: 'x' }) };
  await sendInspectionReport({
    to: 'dispatch@broker.com',
    form: getForm('flatbed-6'),
    inspection: inspection(),
    pdf: Buffer.from('%PDF-'),
    senderEmail: 'nandu@outlook.com',
    transporter,
  });

  assert.deepEqual(sent.from, { name: 'Nandu Pena via CTPAT Inspections', address: sent.from.address });
  assert.equal(sent.replyTo, 'nandu@outlook.com');
  assert.equal(sent.cc, 'nandu@outlook.com', 'the inspector gets a copy');
  assert.match(sent.text, /Replies to this email go to the inspector \(nandu@outlook\.com\)/);
});

test('no copy is sent when the inspector is also the recipient, or when copies are turned off', () => {
  const same = senderHeaders({ inspectorName: 'A', senderEmail: 'Me@Gmail.com', to: 'me@gmail.com', env: {} });
  assert.equal(same.cc, undefined);
  assert.equal(same.replyTo, 'Me@Gmail.com');

  const off = senderHeaders({ inspectorName: 'A', senderEmail: 'a@b.com', to: 'c@d.com', env: { EMAIL_CC_SENDER: 'false' } });
  assert.equal(off.cc, undefined);
  assert.equal(off.replyTo, 'a@b.com');
});

test('without a signed-in address or name the app address is used unchanged', () => {
  const headers = senderHeaders({ inspectorName: '', to: 'c@d.com', env: { EMAIL_FROM: 'app@example.com' } });
  assert.deepEqual(headers, { from: 'app@example.com' });
});

test('gmail-api sends from the app account even with an inspector name', () => {
  const headers = senderHeaders({
    inspectorName: 'Nandu Pena',
    senderEmail: 'n@outlook.com',
    to: 'x@y.com',
    env: { EMAIL_PROVIDER: 'gmail-api', GMAIL_USER: 'app@gmail.com', EMAIL_FROM: 'other@example.com' },
  });
  assert.deepEqual(headers.from, { name: 'Nandu Pena via CTPAT Inspections', address: 'app@gmail.com' });
});

test('sent from the user\'s own mailbox: their address in From, no Reply-To, copy or reply note', async () => {
  let sent;
  const transporter = { sendMail: async (message) => ((sent = message), { messageId: 'x' }) };
  await sendInspectionReport({
    to: 'dispatch@broker.com',
    form: getForm('flatbed-6'),
    inspection: inspection(),
    pdf: Buffer.from('%PDF-'),
    senderEmail: 'nandu@outlook.com',
    sendAsUser: 'nandu@outlook.com',
    transporter,
  });
  assert.deepEqual(sent.from, { name: 'Nandu Pena', address: 'nandu@outlook.com' });
  assert.equal(sent.replyTo, undefined);
  assert.equal(sent.cc, undefined);
  assert.doesNotMatch(sent.text, /Replies to this email/);
});
