const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const corsMiddleware = require('../src/middleware/cors');

const SITE = 'https://ctpat-inspection-app-static-site.onrender.com';

/** A preflight like the browser sends before a POST, against a bare app with only CORS. */
const preflight = async (origin) => {
  const app = express();
  app.use(corsMiddleware);
  app.post('/api/inspections', (req, res) => res.json({}));
  const server = app.listen(0);
  try {
    const { port } = server.address();
    return await fetch(`http://127.0.0.1:${port}/api/inspections`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    });
  } finally {
    server.close();
  }
};

test('in production, configured sites are allowed even if written with a slash or a path', async (t) => {
  const saved = { NODE_ENV: process.env.NODE_ENV, CORS_ORIGIN: process.env.CORS_ORIGIN };
  t.after(() => Object.assign(process.env, saved));
  process.env.NODE_ENV = 'production';

  // Exactly what was set on Render: a trailing slash the browser never sends.
  for (const configured of [`${SITE}/`, `${SITE}/login`, ` ${SITE} , http://localhost:8081`]) {
    process.env.CORS_ORIGIN = configured;
    const response = await preflight(SITE);
    assert.equal(response.status, 204, configured);
    assert.equal(response.headers.get('access-control-allow-origin'), SITE, configured);
  }

  // Any other site is refused cleanly: no CORS header, and no server error.
  process.env.CORS_ORIGIN = SITE;
  const refused = await preflight('https://evil.example.com');
  assert.ok(refused.status < 500, `refused without a server error (got ${refused.status})`);
  assert.equal(refused.headers.get('access-control-allow-origin'), null);
});
