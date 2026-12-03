/**
 * Email Service
 * Sends a finished inspection PDF by email. SMTP settings come only from the
 * server's environment - a client can choose the recipient, never the server.
 */

const nodemailer = require('nodemailer');

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let cachedTransporter = null;

// Fail fast instead of Nodemailer's defaults (up to 2 minutes to connect, 10 to send).
const SMTP_TIMEOUTS = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 };

/** Providers that need outbound SMTP ports, which Render's free plan blocks. */
const SMTP_PROVIDERS = new Set(['smtp', 'gmail', 'sendgrid']);

// Fixed on purpose: configuration can never point the server at another host.
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

const providerOf = (env) => (env.EMAIL_PROVIDER || 'smtp').trim().toLowerCase();

const timeoutOf = (env) => Number(env.EMAIL_TIMEOUT_MS) || 15000;

/**
 * Builds a short error from Google's answer. Only the status and Google's own error fields are
 * used, never the request, so tokens and secrets cannot end up in logs.
 */
const googleError = async (step, response) => {
  const body = await response.json().catch(() => null);
  const code = typeof body?.error === 'string' ? body.error : body?.error?.status;
  const detail = typeof body?.error === 'string' ? body.error_description : body?.error?.message;
  if (code === 'invalid_grant') {
    return new Error(
      `Gmail API ${step} failed: the refresh token was revoked or has expired. Create a new one with npm run gmail:auth.`
    );
  }
  return new Error(`Gmail API ${step} failed (HTTP ${response.status})${code ? `: ${code}` : ''}${detail ? ` - ${String(detail).slice(0, 200)}` : ''}`);
};

const asNetworkError = (step, error) =>
  error?.name === 'TimeoutError' || error?.name === 'AbortError'
    ? new Error(`Gmail API ${step} timed out`)
    : new Error(`Gmail API ${step} failed: ${error?.message || 'network error'}`);

/**
 * Sends through the Gmail API over HTTPS (port 443), for hosts that block SMTP ports.
 * Same shape as a Nodemailer transporter: `sendMail(message)` resolves to `{ messageId }`.
 * Needs only the gmail.send permission, which cannot read or change the mailbox.
 */
const createGmailApiTransporter = ({
  clientId,
  clientSecret,
  refreshToken,
  fetchImpl = fetch,
  timeoutMs = 15000,
  now = Date.now,
}) => {
  // Formats the message exactly like the SMTP transports do, without sending it.
  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
  let accessToken = null;
  let expiresAt = 0;

  const call = async (step, url, init) => {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw asNetworkError(step, error);
    }
  };

  const getAccessToken = async () => {
    if (accessToken && now() < expiresAt - 60000) return accessToken;
    const response = await call('sign-in', GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
      }).toString(),
    });
    if (!response.ok) throw await googleError('sign-in', response);
    const data = await response.json();
    accessToken = data.access_token;
    expiresAt = now() + (Number(data.expires_in) || 3600) * 1000;
    return accessToken;
  };

  return {
    async sendMail(message) {
      const { message: raw } = await composer.sendMail(message);
      const token = await getAccessToken();
      const response = await call('send', GMAIL_SEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw: raw.toString('base64url') }),
      });
      if (response.status === 401) accessToken = null; // Renew on the next attempt.
      if (!response.ok) throw await googleError('send', response);
      const data = await response.json();
      return { messageId: data.id };
    },
  };
};

const createTransporter = (env = process.env) => {
  switch (providerOf(env)) {
    case 'gmail-api':
      return createGmailApiTransporter({
        clientId: env.GMAIL_CLIENT_ID,
        clientSecret: env.GMAIL_CLIENT_SECRET,
        refreshToken: env.GMAIL_REFRESH_TOKEN,
        timeoutMs: timeoutOf(env),
      });
    case 'sendgrid':
      return nodemailer.createTransport({
        host: 'smtp.sendgrid.net',
        port: 587,
        auth: { user: 'apikey', pass: env.SENDGRID_API_KEY },
        ...SMTP_TIMEOUTS,
      });
    case 'gmail':
      return nodemailer.createTransport({
        service: 'gmail',
        auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD },
        ...SMTP_TIMEOUTS,
      });
    default:
      return nodemailer.createTransport({
        host: env.SMTP_HOST || 'localhost',
        port: Number(env.SMTP_PORT) || 587,
        secure: env.SMTP_SECURE === 'true',
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
        ...SMTP_TIMEOUTS,
      });
  }
};

const REQUIRED_BY_PROVIDER = {
  'gmail-api': ['GMAIL_USER', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN'],
  gmail: ['GMAIL_USER', 'GMAIL_APP_PASSWORD'],
  sendgrid: ['SENDGRID_API_KEY'],
  smtp: ['SMTP_HOST'],
};

/**
 * Describes the email setup for the startup log. Never returns secret values.
 * @returns {{provider: string, sender: string, missing: string[], warnings: string[]}}
 */
const checkEmailConfig = (env = process.env) => {
  const provider = providerOf(env);
  const required = REQUIRED_BY_PROVIDER[provider];
  const warnings = [];
  if (!required) warnings.push(`Unknown EMAIL_PROVIDER "${provider}"; falling back to smtp.`);
  const missing = (required || REQUIRED_BY_PROVIDER.smtp).filter((name) => !env[name]);
  if (env.NODE_ENV === 'production' && SMTP_PROVIDERS.has(provider)) {
    warnings.push(
      `EMAIL_PROVIDER=${provider} sends over SMTP ports, which hosts such as Render's free plan block. Use gmail-api.`
    );
  }
  return { provider, sender: fromAddress(env), missing, warnings };
};

const getTransporter = () => {
  if (!cachedTransporter) cachedTransporter = createTransporter();
  return cachedTransporter;
};

/** Gmail only sends as the signed-in account, so with gmail-api that account is always the sender. */
const fromAddress = (env = process.env) =>
  (providerOf(env) === 'gmail-api' && env.GMAIL_USER) ||
  env.EMAIL_FROM ||
  env.SMTP_USER ||
  'noreply@ctpat-inspections.app';

/** Safe for a file name: letters, digits, dot, dash and underscore only. */
const toFileNamePart = (value) => String(value).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 40);

// Records saved before the freight bill existed have none, so it is optional here.
const freightBillOf = (inspection) => inspection.values?.freightBillNumber;

const pdfFileName = (inspection) => {
  const { formId, summaryId, createdAt } = inspection;
  const day = new Date(createdAt).toISOString().slice(0, 10);
  const freightBill = freightBillOf(inspection);
  const parts = ['CTPAT', formId, ...(freightBill ? [`FB-${freightBill}`] : []), summaryId, day];
  return `${parts.map(toFileNamePart).join('_')}.pdf`;
};

const APP_NAME = 'CTPAT Inspections';

const sameAddress = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/**
 * Who a report appears to come from. Mail is always sent by the app's own account: sending
 * "as" a user's Gmail or Outlook address without their mailbox's permission would be rejected
 * as spoofing. Instead the inspector's name is shown, replies go to the inspector, and the
 * inspector gets a copy.
 * @param {{inspectorName?: string, senderEmail?: string, to: string, env?: object}} args
 */
const senderHeaders = ({ inspectorName, senderEmail, to, env = process.env }) => {
  const name = String(inspectorName || '').trim();
  const headers = { from: name ? { name: `${name} via ${APP_NAME}`, address: fromAddress(env) } : fromAddress(env) };
  if (senderEmail) {
    headers.replyTo = senderEmail;
    if (env.EMAIL_CC_SENDER !== 'false' && !sameAddress(senderEmail, to)) headers.cc = senderEmail;
  }
  return headers;
};

/**
 * @param {object} args
 * @param {string} args.to
 * @param {object} args.form
 * @param {object} args.inspection
 * @param {Buffer} args.pdf
 * @param {string} [args.senderEmail] the signed-in user's email: Reply-To, and a copy (Cc)
 * @param {object} [args.transporter]
 */
const sendInspectionReport = async ({ to, form, inspection, pdf, senderEmail, transporter = getTransporter() }) => {
  const { values } = inspection;
  const freightBill = freightBillOf(inspection);
  const summary = [
    ...(inspection.companyName ? [['Company', inspection.companyName]] : []),
    ['Form', form.label],
    ...(freightBill ? [['Freight Bill', freightBill]] : []),
    ['Reference', inspection.summaryId],
    ['Inspector', values.printName],
    ['Date', `${values.date} ${values.time}`],
  ];
  const replyNote = senderEmail ? `Replies to this email go to the inspector (${senderEmail}).` : null;

  const info = await transporter.sendMail({
    ...senderHeaders({ inspectorName: values.printName, senderEmail, to }),
    to,
    subject: `${inspection.companyName ? `${inspection.companyName} - ` : ''}CTPAT ${form.label} Inspection - ${
      freightBill ? `Freight Bill ${freightBill}` : inspection.summaryId
    }`,
    text: ['CTPAT Inspection Report', '', ...summary.map(([k, v]) => `${k}: ${v}`), ...(replyNote ? ['', replyNote] : [])].join('\n'),
    html: `<h2>CTPAT Inspection Report</h2><ul>${summary
      .map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`)
      .join('')}</ul><p>The completed form is attached.</p>${replyNote ? `<p>${escapeHtml(replyNote)}</p>` : ''}`,
    attachments: [{ filename: pdfFileName(inspection), content: pdf, contentType: 'application/pdf' }],
  });

  return { messageId: info.messageId, recipient: to };
};

/**
 * Tells the account owner, and the administrator if one is configured, that the account's
 * password was just changed. The owner's copy doubles as a security warning.
 * @param {{userEmail: string, adminEmail?: string, changedAt: Date, transporter?: object}} args
 * @returns {Promise<{recipients: string[]}>}
 */
const sendPasswordChangedNotice = async ({ userEmail, adminEmail, changedAt, transporter = getTransporter() }) => {
  const when = changedAt.toUTCString();
  const recipients = [];

  await transporter.sendMail({
    from: fromAddress(),
    to: userEmail,
    subject: 'Your CTPAT Inspection password was changed',
    text: [
      `The password for your CTPAT Inspection account (${userEmail}) was changed on ${when}.`,
      '',
      'If you did this, you can ignore this email.',
      'If you did not, reset your password in the app right away with "Forgot password?" and tell your administrator.',
    ].join('\n'),
    html: `<h2>Your password was changed</h2>
<p>The password for your CTPAT Inspection account (<strong>${escapeHtml(userEmail)}</strong>) was changed on ${escapeHtml(when)}.</p>
<p>If you did this, you can ignore this email.</p>
<p><strong>If you did not</strong>, reset your password in the app right away with "Forgot password?" and tell your administrator.</p>`,
  });
  recipients.push(userEmail);

  if (adminEmail && adminEmail.toLowerCase() !== userEmail.toLowerCase()) {
    await transporter.sendMail({
      from: fromAddress(),
      to: adminEmail,
      subject: `CTPAT Inspection: password changed for ${userEmail}`,
      text: `The user ${userEmail} changed their password on ${when}.`,
      html: `<p>The user <strong>${escapeHtml(userEmail)}</strong> changed their password on ${escapeHtml(when)}.</p>`,
    });
    recipients.push(adminEmail);
  }

  return { recipients };
};

module.exports = {
  sendInspectionReport,
  sendPasswordChangedNotice,
  pdfFileName,
  createTransporter,
  createGmailApiTransporter,
  checkEmailConfig,
  senderHeaders,
};
