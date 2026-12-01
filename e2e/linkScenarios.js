/**
 * Browser scenarios for links in Supabase emails, as sent by the dashboard's "Send password
 * recovery" and "Send magic link" buttons (and by the app's own "Forgot password?").
 *
 * The real link goes to Supabase first, which then sends the browser or phone to the app's
 * return address with the session after the "#". These tests open that return address
 * directly, exactly as Supabase would hand it over.
 *
 * Run last: the recovery scenario changes the test account's password (and puts it back).
 */
const assert = require('node:assert/strict');
const { WEB_PORT, TEST_LOGIN } = require('./config');

const APP = `http://localhost:${WEB_PORT}`;

const visible = (locator) => locator.locator('visible=true');
const heading = (page, name) => visible(page.getByRole('heading', { name, exact: true }));
const home = (page) => visible(page.getByText('Start Inspection', { exact: true }));

/** The address Supabase sends the user to after they tap a link in an email. */
const returnAddress = (accessToken, type) =>
  `${APP}/auth-callback#access_token=${accessToken}&expires_at=${Math.floor(Date.now() / 1000) + 3600}` +
  `&expires_in=3600&refresh_token=e2e-refresh&token_type=bearer&type=${type}`;

const freshPage = async (browser) => {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
  return { context, page: await context.newPage() };
};

const recoveryLink = async (browser, servers) => {
  const { context, page } = await freshPage(browser);
  const user = servers.supabase.users.get(TEST_LOGIN.email);
  const noticesBefore = servers.notices.length;

  await page.goto(returnAddress(servers.accessToken, 'recovery'));
  await heading(page, 'Choose a new password').waitFor();
  assert.equal(await home(page).count(), 0, 'the app stays closed until a new password is chosen');
  assert.ok(!page.url().includes('access_token'), 'the tokens are removed from the address bar');

  // Reopening the app does not skip the step.
  await page.goto(APP);
  await heading(page, 'Choose a new password').waitFor();
  assert.equal(await home(page).count(), 0, 'reloading does not skip choosing a password');

  const passwordField = visible(page.getByLabel('New password', { exact: true }));
  await passwordField.fill('weak');
  await visible(page.getByRole('button', { name: 'Save new password', exact: true })).click();
  await visible(page.getByRole('alert')).waitFor();
  assert.equal(user.password, TEST_LOGIN.password, 'a weak password is not sent');

  await passwordField.fill('N3w!Passw0rd');
  await visible(page.getByRole('button', { name: 'Save new password', exact: true })).click();
  await home(page).waitFor();
  assert.equal(user.password, 'N3w!Passw0rd', 'the new password was saved in Supabase');

  // The notice is sent right after saving; give the request a moment to land.
  for (let i = 0; i < 50 && servers.notices.length === noticesBefore; i += 1) await page.waitForTimeout(100);
  assert.equal(servers.notices.length, noticesBefore + 1, 'the backend was asked to email the user and the admin');
  assert.equal(servers.notices.at(-1).userEmail, TEST_LOGIN.email);
  assert.equal(servers.notices.at(-1).adminEmail, 'admin@example.com');

  user.password = TEST_LOGIN.password;
  await context.close();
  console.log('ok  recovery link: opens "choose a new password", cannot be skipped, saves it, user and admin notified');
};

const magicLink = async (browser, servers) => {
  const { context, page } = await freshPage(browser);
  const noticesBefore = servers.notices.length;
  await page.goto(returnAddress(servers.accessToken, 'magiclink'));
  await home(page).waitFor();
  assert.equal(await heading(page, 'Choose a new password').count(), 0, 'a magic link does not ask for a password');
  assert.equal(servers.notices.length, noticesBefore, 'no password notice for a magic link');
  await context.close();
  console.log('ok  magic link: signs straight in to the home screen');
};

const expiredLink = async (browser) => {
  const { context, page } = await freshPage(browser);
  await page.goto(
    `${APP}/auth-callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`
  );
  const message = visible(page.getByRole('alert'));
  await message.waitFor();
  assert.match(await message.innerText(), /expired or was already used/);
  assert.equal(await home(page).count(), 0);
  await visible(page.getByRole('button', { name: 'Back to sign in', exact: true })).click();
  await visible(page.getByText('Sign in to continue')).waitFor();
  await context.close();
  console.log('ok  expired link: explained, with a way back to sign in');
};

const linkScenarios = async (browser, servers) => {
  await expiredLink(browser);
  await magicLink(browser, servers);
  await recoveryLink(browser, servers);
};

module.exports = { linkScenarios };
