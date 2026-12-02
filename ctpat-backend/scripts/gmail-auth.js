#!/usr/bin/env node
/**
 * One-time helper: gets the GMAIL_REFRESH_TOKEN the backend needs for EMAIL_PROVIDER=gmail-api.
 * Run it on your own computer, not on the server:
 *
 *   GMAIL_CLIENT_ID=... GMAIL_CLIENT_SECRET=... npm run gmail:auth
 *
 * It asks Google only for permission to send mail (gmail.send), which cannot read, delete or
 * change anything in the mailbox. The token is printed to this terminal once and never saved.
 * Copy it straight into the server's environment settings (Render: Environment).
 *
 * Security: Google's answer is accepted only on 127.0.0.1, only with the random `state` this run
 * created, and the code can only be exchanged with this run's PKCE verifier. The script stops
 * after one sign-in or after 5 minutes.
 */

const http = require('node:http');
const crypto = require('node:crypto');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const GIVE_UP_AFTER_MS = 5 * 60 * 1000;

const clientId = process.env.GMAIL_CLIENT_ID;
const clientSecret = process.env.GMAIL_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error('Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in the environment first (not as arguments,');
  console.error('so they stay out of your shell history), for example from a local .env file.');
  process.exit(1);
}

const state = crypto.randomBytes(24).toString('base64url');
const verifier = crypto.randomBytes(48).toString('base64url');
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

let finished = false;

const finish = (server, code, message) => {
  if (message) (code === 0 ? console.log : console.error)(message);
  finished = true;
  server.close();
  process.exitCode = code;
};

const reply = (res, status, text) => {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
};

const exchange = async (code, redirectUri) => {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }).toString(),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${data.error || `HTTP ${response.status}`}${data.error_description ? ` - ${data.error_description}` : ''}`);
  if (!data.refresh_token) throw new Error('Google returned no refresh token. Remove the app under Google Account > Security > Third-party access and run this again.');
  if (!String(data.scope || '').split(' ').includes(SCOPE)) throw new Error('The send permission was not granted.');
  return data.refresh_token;
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (finished || url.pathname !== '/') return reply(res, 404, 'Not found');
  if (url.searchParams.get('state') !== state) return reply(res, 400, 'This sign-in did not come from this run. Close this tab.');

  const error = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  if (error || !code) {
    reply(res, 400, 'Sign-in was cancelled. You can close this tab.');
    return finish(server, 1, `Sign-in did not complete${error ? `: ${error}` : ''}.`);
  }

  finished = true;
  try {
    const refreshToken = await exchange(code, `http://127.0.0.1:${server.address().port}`);
    reply(res, 200, 'Done. Go back to the terminal, then close this tab.');
    finish(
      server,
      0,
      [
        '',
        'Put this in the server environment as GMAIL_REFRESH_TOKEN (keep it secret, do not commit it):',
        '',
        refreshToken,
        '',
        'Also set EMAIL_PROVIDER=gmail-api, GMAIL_USER, GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.',
      ].join('\n')
    );
  } catch (exchangeError) {
    reply(res, 500, 'Something went wrong. See the terminal.');
    finish(server, 1, `Could not get the token: ${exchangeError.message}`);
  }
});

server.listen(0, '127.0.0.1', () => {
  const redirectUri = `http://127.0.0.1:${server.address().port}`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  console.log('Open this link in a browser and sign in with the Gmail account the app should send from:\n');
  console.log(`${AUTH_URL}?${params}\n`);
  console.log('Waiting for Google (5 minutes)...');
  setTimeout(() => !finished && finish(server, 1, 'Gave up waiting for the sign-in.'), GIVE_UP_AFTER_MS).unref();
});
