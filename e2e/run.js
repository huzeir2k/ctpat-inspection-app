/**
 * Browser run: opens the real app (web build), signs in with an injected
 * session, and for each of the five forms picks it from the dropdown, ticks the
 * checklist, fills every sign-off field, submits, and then checks what the
 * server stored (record, PDF text) and what the history screen shows.
 *
 *   npm run build-web   (once, and after changing the app)
 *   npm test
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright-core');
const { WEB_PORT, USER_ID, TEST_LOGIN } = require('./config');
const { startServers } = require('./server');
const { accountScenarios } = require('./accountScenarios');
const { responsiveScenarios } = require('./responsiveScenarios');
const { linkScenarios } = require('./linkScenarios');
const { sessionScript } = require('./session');

const backend = path.resolve(__dirname, '../ctpat-backend');
const { listForms } = require(path.join(backend, 'src/forms'));

const SCREENSHOTS = path.join(__dirname, 'screenshots');
const APP = `http://localhost:${WEB_PORT}`;
const FREIGHT_BILL = 'FB-0012345';
const SAMPLE = { text: 'T-4821', date: '10/05/2026', time: '14:30', name: 'María Núñez' };

/** The browser to use: $CHROME_PATH, else the one playwright installed. */
const launch = () =>
  chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });

const pdfText = (buffer) => {
  const file = path.join(os.tmpdir(), `e2e-${process.pid}.pdf`);
  fs.writeFileSync(file, buffer);
  try {
    return execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  } finally {
    fs.rmSync(file, { force: true });
  }
};

// ---------------------------------------------------------------------------
// Filling the form the way a person would, driven by the form definition.
// ---------------------------------------------------------------------------

const labelOf = (page, field) => page.getByText(`${field.label} *`, { exact: true });

const valueFor = (field) => {
  if (field.key === 'freightBillNumber') return FREIGHT_BILL;
  if (field.type === 'date') return SAMPLE.date;
  if (field.type === 'time') return SAMPLE.time;
  return field.key.endsWith('Name') ? SAMPLE.name : SAMPLE.text;
};

const fillField = async (page, field, selectedChoices) => {
  const label = labelOf(page, field);
  switch (field.type) {
    case 'text':
    case 'date':
    case 'time':
      await label.locator('xpath=following-sibling::input[1]').fill(valueFor(field));
      break;
    case 'boolean':
      await label.locator('xpath=following-sibling::*[1]').click();
      break;
    case 'choice': {
      const option = field.options[0]; // first option, so dependent fields (Cross-Dock direction) appear
      selectedChoices[field.key] = option.value;
      await label.locator('xpath=..').getByText(option.label, { exact: true }).click();
      break;
    }
    case 'signature': {
      const group = label.locator('xpath=..');
      await group.getByText('Add Signature', { exact: true }).click();
      await page.getByPlaceholder('Type your signature here...').fill(SAMPLE.name);
      await page.getByText('Save Signature', { exact: true }).click();
      await answerDialog(page, 'Success'); // "Signature saved successfully", as on phones
      await group.getByText(`✓ Signed: ${SAMPLE.name}`).waitFor(); // scoped: a form has two signatures
      // Wait for the modal's slide-out to finish; input typed while it closes can be lost.
      await page.getByPlaceholder('Type your signature here...').waitFor({ state: 'detached' });
      break;
    }
    default:
      throw new Error(`Test cannot fill field type ${field.type}`);
  }
};

const isVisible = (field, chosen) => !field.showWhen || chosen[field.showWhen.field] === field.showWhen.equals;

const chooseForm = async (page, form) => {
  await page.getByLabel('Choose inspection type').click();
  await page.getByText(form.label, { exact: true }).click();
  await page.getByText(`Checklist (0/${form.checklist.length})`).waitFor();
};

const tickChecklist = async (page, form) => {
  const boxes = page.getByRole('checkbox');
  assert.equal(await boxes.count(), form.checklist.length, `${form.id}: one checkbox per checklist item`);
  for (let i = 0; i < form.checklist.length; i += 1) await boxes.nth(i).click();
  await page.getByText(`Checklist (${form.checklist.length}/${form.checklist.length})`).waitFor();
};

const fillSignoff = async (page, form) => {
  await page.getByText('Sign Off', { exact: true }).click();
  const chosen = {};
  // Re-check visibility after every choice: some fields only appear once another is answered.
  for (const field of form.fields) {
    if (!isVisible(field, chosen)) continue;
    await fillField(page, field, chosen);
  }
  return chosen;
};

/** Answers the in-app dialog the web shows in place of Alert.alert. Returns its text. */
const answerDialog = async (page, title, button = 'OK') => {
  const dialog = page.getByRole('alertdialog');
  await dialog.getByText(title, { exact: true }).waitFor();
  const text = await dialog.innerText();
  await dialog.getByText(button, { exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  return text;
};

const submit = async (page) => {
  const responsePromise = page.waitForResponse((r) => r.url().endsWith('/api/inspections') && r.request().method() === 'POST');
  await page.getByText('Submit Inspection', { exact: true }).click();
  return responsePromise;
};

// ---------------------------------------------------------------------------
// Login screen: what a signed-out user sees first, and what it says when sign-in fails.
// ---------------------------------------------------------------------------

/** Records whether the home or login screen was EVER on screen, even for one frame. */
const screenWatcher = () => `
  window.__seen = { home: false, login: false };
  const check = () => {
    const text = document.body ? document.body.innerText : '';
    if (text.includes('Start Inspection')) window.__seen.home = true;
    if (text.includes('Sign in to continue')) window.__seen.login = true;
  };
  new MutationObserver(check).observe(document, { subtree: true, childList: true, characterData: true });
`;

const seen = (page) => page.evaluate(() => window.__seen);

const trySignIn = async (page, email, password) => {
  await page.getByPlaceholder('you@company.com').fill(email);
  await page.getByPlaceholder('••••••••').fill(password);
  await page.getByText('Sign In', { exact: true }).click();
};

const bannerText = async (page, expected) => {
  const banner = page.getByRole('alert');
  await banner.waitFor();
  assert.match(await banner.innerText(), expected);
};

const loginScenarios = async (browser) => {
  // Signed out: login first, home never shown.
  const signedOut = await browser.newContext({ viewport: { width: 430, height: 932 } });
  await signedOut.addInitScript(screenWatcher());
  const page = await signedOut.newPage();
  await page.goto(APP);
  await page.getByText('Sign in to continue').waitFor();
  assert.deepEqual(await seen(page), { home: false, login: true }, 'login is the first screen; the home screen never flashes');

  // The error message sits between the title block and the form.
  await page.getByText('Sign In', { exact: true }).click();
  await bannerText(page, /Enter your email and password/);
  const y = async (locator) => (await locator.boundingBox()).y;
  const bannerY = await y(page.getByRole('alert'));
  assert.ok((await y(page.getByText('Sign in to continue'))) < bannerY, 'error is below the title');
  assert.ok(bannerY < (await y(page.getByText('Email', { exact: true }))), 'error is above the form');

  await trySignIn(page, TEST_LOGIN.email, 'wrong-password');
  await bannerText(page, /Incorrect email or password/);
  await page.getByPlaceholder('••••••••').fill('x');
  await page.getByRole('alert').waitFor({ state: 'detached' }); // typing clears the message

  await page.route('**/auth/v1/token**', (route) => route.abort('failed'));
  await trySignIn(page, TEST_LOGIN.email, TEST_LOGIN.password);
  await bannerText(page, /No network connection/);

  await page.unroute('**/auth/v1/token**');
  await page.route('**/auth/v1/token**', (route) => route.fulfill({ status: 503, body: '{}', headers: { 'Access-Control-Allow-Origin': '*' } }));
  await trySignIn(page, TEST_LOGIN.email, TEST_LOGIN.password);
  await bannerText(page, /unavailable/);

  await page.unroute('**/auth/v1/token**');
  await trySignIn(page, TEST_LOGIN.email, TEST_LOGIN.password);
  await page.getByText('Start Inspection', { exact: true }).waitFor();
  assert.equal(await page.getByText('Sign in to continue').count(), 0, 'login screen is gone after signing in');
  console.log('ok  login: shown first, no home flash, errors for empty / wrong password / offline / outage, then home');
  await signedOut.close();
};

const returningUserScenario = async (browser, accessToken) => {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
  await context.addInitScript(sessionScript(accessToken));
  await context.addInitScript(screenWatcher());
  const page = await context.newPage();
  await page.goto(APP);
  await page.getByText('Start Inspection', { exact: true }).waitFor();
  assert.deepEqual(await seen(page), { home: true, login: false }, 'a signed-in user goes straight to home, without a login flash');
  console.log('ok  returning user: straight to home, login never shown');
  await context.close();
};

// ---------------------------------------------------------------------------
// Offline: a submission with no signal is kept on the device and sent when the connection returns.
// ---------------------------------------------------------------------------

const outboxLength = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('ctpat_outbox') || '[]').length);

const isCreate = (r) => r.url().endsWith('/api/inspections') && r.request().method() === 'POST';

/** Fills a whole inspection with the given freight bill, ready to submit. */
const fillWithFreightBill = async (page, form, freightBill) => {
  await page.goto(APP);
  await page.getByText('Start Inspection', { exact: true }).click();
  await chooseForm(page, form);
  await tickChecklist(page, form);
  await fillSignoff(page, form);
  const freightField = form.fields.find((f) => f.key === 'freightBillNumber');
  await labelOf(page, freightField).locator('xpath=following-sibling::input[1]').fill(freightBill);
};

const offlineScenario = async (page, servers) => {
  const form = listForms().at(-1);
  const recordsBefore = servers.Inspection.store.length;
  const formCleared = () => page.getByText(`Checklist (0/${form.checklist.length})`).waitFor();

  // 1. The signal drops before Submit: saved on the device, the form is cleared, nothing is sent.
  await fillWithFreightBill(page, form, 'FB-OFFLINE-1');
  await page.context().setOffline(true);
  let attempts = 0;
  const count = (request) => request.method() === 'POST' && request.url().endsWith('/api/inspections') && (attempts += 1);
  page.on('request', count);
  await page.getByText('Submit Inspection', { exact: true }).click();
  await formCleared();
  await answerDialog(page, 'Saved on this device');
  page.off('request', count);
  assert.equal(attempts, 0, 'nothing is sent without signal');
  assert.equal(await outboxLength(page), 1, 'the inspection is kept on the device');

  // 2. The signal returns: it is sent by itself.
  const sent = page.waitForResponse(isCreate);
  await page.context().setOffline(false);
  assert.equal((await sent).status(), 201, 'sent automatically when the connection returned');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('ctpat_outbox') || '[]').length === 0);
  assert.equal(servers.Inspection.store.at(-1).values.freightBillNumber, 'FB-OFFLINE-1');

  // 3. Online, but the server cannot be reached: kept, survives a reload, and "Send now" sends it.
  await fillWithFreightBill(page, form, 'FB-OFFLINE-2');
  await page.route('**/api/inspections', (route) => route.abort('connectionrefused'));
  await page.getByText('Submit Inspection', { exact: true }).click();
  await formCleared();
  await answerDialog(page, 'Saved on this device');
  assert.equal(await outboxLength(page), 1, 'kept while the server is unreachable');

  await page.goto(`${APP}/history`);
  await page.getByText('Waiting to send (1)').waitFor();
  await page.getByText('Waiting for signal. It will be sent automatically.').waitFor();
  await page.screenshot({ path: path.join(SCREENSHOTS, 'history-waiting.png'), fullPage: true });

  await page.unroute('**/api/inspections');
  const resent = page.waitForResponse(isCreate);
  await page.getByText('Send now', { exact: true }).click();
  assert.equal((await resent).status(), 201, '"Send now" sent it');
  await page.getByText('Waiting to send').waitFor({ state: 'detached' });
  await page.getByText('FB-OFFLINE-2').waitFor();

  const bills = servers.Inspection.store.slice(recordsBefore).map((r) => r.values.freightBillNumber);
  assert.deepEqual(bills, ['FB-OFFLINE-1', 'FB-OFFLINE-2'], 'each inspection stored exactly once');
  console.log('ok  offline: kept without signal, sent when it returned, survived a reload, "Send now" works, no duplicates');
};

/**
 * The sign-in token lasts an hour and cannot be renewed without signal. An inspector who
 * opens the app offline after that must still get in and be able to queue an inspection.
 */
const expiredOfflineScenario = async (browser, servers) => {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
  await context.addInitScript(sessionScript(servers.accessToken, { expired: true }));
  await context.addInitScript(screenWatcher());
  const page = await context.newPage();
  // No signal for Supabase: renewing the token fails like it does on a phone without signal.
  await page.route('**/auth/v1/token**', (route) => route.abort('internetdisconnected'));

  const form = listForms()[0];
  await fillWithFreightBill(page, form, 'FB-EXPIRED-1');
  assert.equal((await seen(page)).login, false, 'an expired sign-in without signal does not send the inspector to sign in');

  await context.setOffline(true);
  await page.getByText('Submit Inspection', { exact: true }).click();
  await page.getByText(`Checklist (0/${form.checklist.length})`).waitFor();
  await answerDialog(page, 'Saved on this device');
  assert.equal(await outboxLength(page), 1, 'queued although the token had expired');

  // Signal returns: the sign-in is renewed and the inspection sent.
  await page.unroute('**/auth/v1/token**');
  const sent = page.waitForResponse(isCreate);
  await context.setOffline(false);
  assert.equal((await sent).status(), 201, 'sent once the connection returned');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('ctpat_outbox') || '[]').length === 0);
  assert.equal(servers.Inspection.store.at(-1).values.freightBillNumber, 'FB-EXPIRED-1');
  console.log('ok  expired sign-in without signal: still signed in, inspection queued, sent when the signal returned');
  await context.close();
};

// ---------------------------------------------------------------------------
// Messages on the web: react-native-web drops Alert.alert, so a Submit with a field missing
// looked like nothing happened. The app shows them as an in-app dialog instead.
// ---------------------------------------------------------------------------

const webDialogScenario = async (browser, servers) => {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
  await context.addInitScript(sessionScript(servers.accessToken));
  const page = await context.newPage();
  const form = listForms().at(-1);
  let creates = 0;
  page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/inspections') && (creates += 1));

  await page.goto(APP);
  await page.getByText('Start Inspection', { exact: true }).click();
  await chooseForm(page, form);
  await tickChecklist(page, form);
  await page.getByText('Sign Off', { exact: true }).click();
  await page.getByText('Submit Inspection', { exact: true }).click();

  const dialog = page.getByRole('alertdialog');
  await dialog.getByText('Missing Information', { exact: true }).waitFor();
  const text = await dialog.innerText();
  const signatures = form.fields.filter((f) => f.required && !f.showWhen && f.type === 'signature');
  assert.ok(signatures.length > 0);
  for (const field of signatures) assert.ok(text.includes(`• ${field.label}`), `the dialog lists ${field.label}`);
  assert.equal(creates, 0, 'nothing is sent while fields are missing');
  await page.screenshot({ path: path.join(SCREENSHOTS, 'web-missing-information.png') });

  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.getByText('Submit Inspection', { exact: true }).waitFor();
  console.log('ok  web: Submit with missing fields explains what is missing in a dialog');
  await context.close();
};

/**
 * Settings: the default report email and inspector name fill in each new inspection, the
 * company name travels with it, the report is emailed from the user's own mail program (the
 * server sends nothing), and an inspection queued without signal says when it can be emailed.
 */
const settingsScenario = async (browser, servers) => {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 }, acceptDownloads: true });
  await context.addInitScript(sessionScript(servers.accessToken));
  // Records the mailto: links the app opens instead of opening a mail program.
  await context.addInitScript(() => {
    window.__opened = [];
    window.open = (url) => {
      window.__opened.push(String(url));
      return null;
    };
  });
  const page = await context.newPage();
  const form = listForms()[0];
  const nameFields = form.fields.filter((f) => f.type === 'text' && f.key.endsWith('Name'));
  const input = (field) => labelOf(page, field).locator('xpath=following-sibling::input[1]');
  const toast = page.getByTestId('status-toast');

  await page.goto(`${APP}/settings`);
  await page.getByPlaceholder('Enter your full name').fill('  Maria Gonzalez ');
  await page.getByPlaceholder('Enter company name').fill('ACME Trucking');
  await page.getByText('Save Inspector Information', { exact: true }).click();
  await answerDialog(page, 'Saved');
  await page.getByText('Add Email', { exact: true }).click();
  await page.getByPlaceholder('example@ctpat.gov').fill('dispatch@example.com');
  await page.getByText('Save Email', { exact: true }).click();
  await answerDialog(page, 'Saved');
  await page.getByText('Current Email').waitFor();

  // A new inspection starts with them filled in.
  await page.goto(APP);
  await page.getByText('Start Inspection', { exact: true }).click();
  await chooseForm(page, form);
  await page.getByText('Sign Off', { exact: true }).click();
  assert.equal(await page.getByLabel('Email report to').inputValue(), 'dispatch@example.com', 'default report email filled in');
  assert.ok(nameFields.length > 0, `${form.id} has name fields`);
  for (const field of nameFields) {
    assert.equal(await input(field).inputValue(), 'Maria Gonzalez', `${field.key} filled in with the inspector name`);
  }
  await page.getByText(`Checklist (0/${form.checklist.length})`).click();
  await tickChecklist(page, form);
  await fillSignoff(page, form);
  const reportsBefore = servers.reports.length;
  let serverEmailed = false;
  page.on('request', (r) => {
    if (r.url().endsWith('/send-email')) serverEmailed = true;
  });
  const response = await submit(page);
  assert.equal(response.status(), 201);
  // Browsers only open the mail program right after a click, so the web asks for one.
  const dialog = page.getByRole('alertdialog');
  await dialog.getByText('Inspection Submitted').waitFor();
  const download = page.waitForEvent('download');
  await dialog.getByText('Email Report', { exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.match((await download).suggestedFilename(), /\.pdf$/, 'the report PDF is downloaded to attach');
  await page.waitForFunction(() => window.__opened.some((url) => url.startsWith('mailto:')));
  const mailto = new URL((await page.evaluate(() => window.__opened)).find((url) => url.startsWith('mailto:')));
  assert.equal(decodeURIComponent(mailto.pathname), 'dispatch@example.com', 'mail program addressed to the default report email');
  assert.match(mailto.searchParams.get('subject'), /^CTPAT Inspection Report - /);
  assert.equal(serverEmailed, false, 'the server is not asked to email the report');
  assert.equal(servers.reports.length, reportsBefore, 'no email sent by the server');
  assert.equal(servers.Inspection.store.at(-1).companyName, 'ACME Trucking', 'company name stored with the inspection');
  assert.equal(await toast.count(), 0, 'no banner for an inspection the submit screen already reported');

  // Uploaded in the background after the signal returns: a banner says to email it from History,
  // even with "Sending updates" off, because it waits for the inspector.
  const sendLater = async (freightBill) => {
    await fillWithFreightBill(page, form, freightBill);
    await page.context().setOffline(true);
    await page.getByText('Submit Inspection', { exact: true }).click();
    await page.getByText(`Checklist (0/${form.checklist.length})`).waitFor();
    await answerDialog(page, 'Saved on this device');
    const sent = page.waitForResponse(isCreate);
    await page.context().setOffline(false);
    await sent;
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('ctpat_outbox') || '[]').length === 0);
  };
  await sendLater('FB-TOAST-1');
  await toast.getByText('Freight bill FB-TOAST-1 was uploaded. Open History to email it.').waitFor();
  await page.screenshot({ path: path.join(SCREENSHOTS, 'status-toast.png') });
  await toast.getByLabel('Dismiss message').click();
  await toast.waitFor({ state: 'detached' });

  await page.goto(`${APP}/settings`);
  await page.getByRole('switch', { name: 'Sending updates' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('ctpat_app_settings') || '{}').notificationsEnabled === false);
  await sendLater('FB-TOAST-2');
  await toast.getByText('Freight bill FB-TOAST-2 was uploaded. Open History to email it.').waitFor();
  assert.equal(servers.Inspection.store.at(-1).values.freightBillNumber, 'FB-TOAST-2');
  assert.equal(servers.reports.length, reportsBefore, 'still no email sent by the server');
  console.log('ok  settings: report email and inspector name filled in, company name sent, report emailed from the mail program, uploads say to email from History');
  await context.close();
};

/**
 * The connection message tells "no internet" apart from "the server is not answering", and
 * a blocked /health (ad blockers) no longer makes the app think it is offline.
 */
const connectionStatusScenario = async (browser, servers) => {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
  await context.addInitScript(sessionScript(servers.accessToken));
  const page = await context.newPage();
  const status = page.getByTestId('connection-status');
  // Like an ad blocker: anything with "health" in the address is blocked.
  await page.route('**/*health*', (route) => route.abort('blockedbyclient'));

  await page.goto(APP);
  await status.getByText('Online', { exact: true }).waitFor();

  await context.setOffline(true);
  await status.getByText('No internet connection').waitFor();
  await context.setOffline(false);
  await status.getByText('Online', { exact: true }).waitFor();

  await page.route('**/api/status', (route) => route.abort('connectionrefused'));
  await page.goto(`${APP}/settings`);
  await status.getByText("Can't reach the server right now").waitFor();
  await page.screenshot({ path: path.join(SCREENSHOTS, 'settings-server-unreachable.png') });
  await page.unroute('**/api/status');
  await page.getByText('Check Connection', { exact: true }).click();
  await status.getByText('Online', { exact: true }).waitFor();
  console.log('ok  connection status: online, no internet and server unreachable told apart; a blocked /health is ignored');
  await context.close();
};

// ---------------------------------------------------------------------------

const run = async () => {
  fs.mkdirSync(SCREENSHOTS, { recursive: true });
  const servers = await startServers();
  const browser = await launch();
  const problems = [];
  let failed = false;

  try {
    await loginScenarios(browser);
    await returningUserScenario(browser, servers.accessToken);
    await accountScenarios(browser, servers.supabase);

    const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
    await context.addInitScript(sessionScript(servers.accessToken));
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));

    for (const form of listForms()) {
      await page.goto(APP);
      await page.getByText('Start Inspection', { exact: true }).click();
      await chooseForm(page, form);
      await tickChecklist(page, form);
      await page.screenshot({ path: path.join(SCREENSHOTS, `${form.id}-checklist.png`), fullPage: true });

      // Required-field check: submitting without a freight bill must not reach the server.
      await fillSignoff(page, form);
      const freightInput = labelOf(page, form.fields.find((f) => f.key === 'freightBillNumber')).locator('xpath=following-sibling::input[1]');
      await freightInput.fill('');
      let reachedServer = false;
      const watch = (request) => request.method() === 'POST' && request.url().endsWith('/api/inspections') && (reachedServer = true);
      page.on('request', watch);
      await page.getByText('Submit Inspection', { exact: true }).click();
      const missing = await answerDialog(page, 'Missing Information');
      page.off('request', watch);
      assert.equal(reachedServer, false, `${form.id}: blank freight bill must be stopped by the app`);
      assert.match(missing, /Freight Bill/, `${form.id}: the dialog names the missing field`);

      await freightInput.fill(FREIGHT_BILL);
      await page.screenshot({ path: path.join(SCREENSHOTS, `${form.id}-signoff.png`), fullPage: true });
      const response = await submit(page);
      assert.equal(response.status(), 201, `${form.id}: server accepted the submission (${await response.text()})`);
      await answerDialog(page, 'Inspection Submitted');

      const record = servers.Inspection.store.at(-1);
      assert.equal(record.formId, form.id);
      assert.equal(record.createdBy, USER_ID);
      assert.equal(record.values.freightBillNumber, FREIGHT_BILL);
      assert.ok(record.checklist.every((item) => item.checked), `${form.id}: every checklist item stored as checked`);
      assert.equal(record.checklist.length, form.checklist.length);

      const printed = pdfText(await servers.storage.read(record.pdfStoragePath));
      assert.match(printed, new RegExp(`Freight Bill #:\\s*${FREIGHT_BILL}`), `${form.id}: freight bill printed on the PDF`);
      // Once as the printed name and at least once as a signature, accents intact.
      assert.ok(printed.split(SAMPLE.name).length > 2, `${form.id}: name and signature printed on the PDF`);
      console.log(`ok  ${form.id}: ${form.checklist.length} checklist items, PDF contains freight bill, name and signature`);
    }

    // History screen reads from the real API.
    await page.goto(`${APP}/history`);
    await page.getByText(`Freight Bill:`).first().waitFor();
    assert.equal(await page.getByText(FREIGHT_BILL).count(), listForms().length, 'history lists every submission with its freight bill');
    await page.screenshot({ path: path.join(SCREENSHOTS, 'history.png'), fullPage: true });
    console.log('ok  history shows all five inspections with their freight bill numbers');

    await offlineScenario(page, servers);
    await expiredOfflineScenario(browser, servers);
    await webDialogScenario(browser, servers);
    await settingsScenario(browser, servers);
    await connectionStatusScenario(browser, servers);

    await responsiveScenarios(browser, servers.accessToken);
    await linkScenarios(browser, servers);
  } catch (error) {
    failed = true;
    console.error('FAILED:', error.message);
  } finally {
    await browser.close();
    await servers.close();
  }

  if (problems.length) console.log(`\nBrowser errors seen (${problems.length}):\n${[...new Set(problems)].map((p) => `  ${p}`).join('\n')}`);
  process.exit(failed ? 1 : 0);
};

run();
