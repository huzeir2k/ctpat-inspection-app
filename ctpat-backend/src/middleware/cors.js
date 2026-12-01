const cors = require('cors');

/**
 * Which websites may call the API from a browser. The mobile app sends no Origin header and
 * is always allowed. In production, CORS_ORIGIN must list the website(s), comma-separated.
 */

/**
 * A browser sends its origin as scheme://host[:port], never with a path or trailing slash.
 * Reduce each configured entry to that form, so "https://site.com/" or "https://site.com/login"
 * pasted into CORS_ORIGIN still match.
 */
const normalizeOrigin = (value) => {
  const trimmed = String(value).trim();
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
};

const allowedOrigins = () =>
  (process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',')
    : ['http://localhost:3000', 'http://localhost:8081', 'http://127.0.0.1:8081']
  )
    .map(normalizeOrigin)
    .filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin || allowedOrigins().includes(normalizeOrigin(origin))) {
      callback(null, true);
    } else if (process.env.NODE_ENV !== 'production') {
      // In development, be more permissive
      callback(null, true);
    } else {
      // Answer without CORS headers (the browser then blocks the call) instead of failing the
      // request with a 500, and say why in the server log.
      console.warn(`CORS: refused origin ${origin}. Allowed: ${allowedOrigins().join(', ') || '(none)'}`);
      callback(null, false);
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Idempotency-Key'],
  maxAge: 3600, // 1 hour
};

module.exports = cors(corsOptions);
module.exports.normalizeOrigin = normalizeOrigin;
