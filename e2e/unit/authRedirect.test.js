/**
 * Unit test for the code that reads Google's return address. The app's TypeScript is
 * compiled on the fly, so the real file is tested, not a copy.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../ctpat-inspection/node_modules/typescript');

const source = fs.readFileSync(path.join(__dirname, '../../ctpat-inspection/app/models/authRedirect.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const moduleExports = {};
new Function('exports', compiled)(moduleExports);
const { parseAuthRedirect, linkNeedsNewPassword, describeLinkError } = moduleExports;

test('reads the tokens Supabase puts after the #', () => {
  const result = parseAuthRedirect('ctpatinspection://auth-callback#access_token=a.b.c&refresh_token=r-1&expires_in=3600&token_type=bearer');
  assert.deepEqual(result, { accessToken: 'a.b.c', refreshToken: 'r-1', type: undefined, error: undefined, errorCode: undefined });
});

test('reads an https return address as well (web)', () => {
  const result = parseAuthRedirect('http://localhost:8081/auth-callback#access_token=a&refresh_token=b');
  assert.equal(result.accessToken, 'a');
  assert.equal(result.refreshToken, 'b');
});

test('reports a refusal with its readable description', () => {
  const result = parseAuthRedirect('ctpatinspection://auth-callback#error=access_denied&error_description=Access+was+denied');
  assert.equal(result.accessToken, undefined);
  assert.equal(result.error, 'Access was denied');
});

test('reads errors that arrive after a ? instead', () => {
  assert.equal(parseAuthRedirect('ctpatinspection://auth-callback?error=server_error').error, 'server_error');
});

test('decodes percent-escapes', () => {
  assert.equal(parseAuthRedirect('x://y#error_description=Bad%20thing%3A%20no').error, 'Bad thing: no');
});

test('an address with nothing useful gives no tokens and no crash', () => {
  for (const url of ['', 'ctpatinspection://auth-callback', 'ctpatinspection://auth-callback#', 'ctpatinspection://auth-callback#%E0%A4%A', 'x://y#=&&=']) {
    const result = parseAuthRedirect(url);
    assert.equal(result.accessToken, undefined, url);
    assert.equal(result.refreshToken, undefined, url);
  }
});

test('the fragment wins over the query, so a forged query cannot replace the tokens', () => {
  const result = parseAuthRedirect('x://y?access_token=forged#access_token=real&refresh_token=r');
  assert.equal(result.accessToken, 'real');
});

// Links in Supabase emails (dashboard "Send password recovery", "Send magic link", invitations).

test('reads what an email link was for', () => {
  const result = parseAuthRedirect('ctpatinspection://auth-callback#access_token=a&refresh_token=b&expires_in=3600&token_type=bearer&type=recovery');
  assert.equal(result.type, 'recovery');
  assert.equal(result.accessToken, 'a');
  assert.equal(parseAuthRedirect('ctpatinspection://auth-callback#access_token=a&refresh_token=b&type=magiclink').type, 'magiclink');
});

test('Google sign-in has no type', () => {
  assert.equal(parseAuthRedirect('ctpatinspection://auth-callback#access_token=a&refresh_token=b&provider_token=g').type, undefined);
});

test('recovery and invitation links require a new password; magic links do not', () => {
  assert.equal(linkNeedsNewPassword('recovery'), true);
  assert.equal(linkNeedsNewPassword('invite'), true);
  assert.equal(linkNeedsNewPassword('magiclink'), false);
  assert.equal(linkNeedsNewPassword(undefined), false);
});

test('an expired or used link gets a message that says what to do', () => {
  const result = parseAuthRedirect('ctpatinspection://auth-callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  assert.equal(result.errorCode, 'otp_expired');
  assert.match(describeLinkError(result), /expired or was already used/);
  assert.equal(describeLinkError(parseAuthRedirect('x://y#error_description=Something+else')), 'Something else');
});
