/**
 * Guesses who hosts an email address, so the app can offer the right "Connect" button.
 * Only a hint: the identity check when connecting is what actually decides.
 *
 * @returns 'google' | 'microsoft' | 'other' | 'unknown' (lookup failed)
 */

const dns = require('node:dns');

const GOOGLE_DOMAINS = new Set(['gmail.com', 'googlemail.com']);
const MICROSOFT_DOMAINS = /^(outlook|hotmail|live|msn|windowslive)\.[a-z.]+$/;

const GOOGLE_MX = /(^|\.)(google\.com|googlemail\.com)$/;
const MICROSOFT_MX = /(^|\.)(mail\.protection\.outlook\.com|outlook\.com|hotmail\.com)$/;

const DAY_MS = 24 * 60 * 60 * 1000;

const domainOf = (email) => String(email || '').split('@').pop().trim().toLowerCase();

const fromMx = (records) => {
  const hosts = records.map((record) => String(record.exchange).toLowerCase().replace(/\.$/, ''));
  if (hosts.some((host) => GOOGLE_MX.test(host))) return 'google';
  if (hosts.some((host) => MICROSOFT_MX.test(host))) return 'microsoft';
  return 'other';
};

/**
 * @param {{resolveMx?: (domain: string) => Promise<Array<{exchange: string}>>, timeoutMs?: number, now?: () => number}} [options]
 */
const createProviderDetector = ({ resolveMx = dns.promises.resolveMx, timeoutMs = 3000, now = Date.now } = {}) => {
  const cache = new Map();

  return async (email) => {
    const domain = domainOf(email);
    if (!domain) return 'unknown';
    if (GOOGLE_DOMAINS.has(domain)) return 'google';
    if (MICROSOFT_DOMAINS.test(domain)) return 'microsoft';

    const cached = cache.get(domain);
    if (cached && now() - cached.at < DAY_MS) return cached.result;

    let timer;
    try {
      const records = await Promise.race([
        resolveMx(domain),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('MX lookup timed out')), timeoutMs);
        }),
      ]);
      const result = fromMx(records || []);
      cache.set(domain, { result, at: now() });
      return result;
    } catch {
      return 'unknown'; // Not cached: try again next time.
    } finally {
      clearTimeout(timer);
    }
  };
};

module.exports = { createProviderDetector };
