/**
 * Shared plumbing for mail providers reached over HTTPS (Gmail API, Microsoft Graph).
 *
 * Errors are built only from the HTTP status and the provider's own error fields, never from the
 * request, so tokens and secrets cannot end up in logs. Each error carries `step` ('sign-in' or
 * 'send') and `status` so callers can tell "certainly not sent" from "maybe sent".
 */

const truncate = (value) => String(value).slice(0, 200);

/** Reads the error code and message from OAuth ({error, error_description}) and API ({error:{...}}) answers. */
const errorFieldsOf = (body) => {
  if (typeof body?.error === 'string') return { code: body.error, detail: body.error_description };
  return { code: body?.error?.status || body?.error?.code, detail: body?.error?.message };
};

/**
 * @param {string} label e.g. "Gmail API"
 * @param {'sign-in'|'send'} step
 * @param {Response} response
 * @param {{revokedHint?: string}} [options]
 */
const providerError = async (label, step, response, { revokedHint = '' } = {}) => {
  const body = await response.json().catch(() => null);
  const { code, detail } = errorFieldsOf(body);
  const message =
    code === 'invalid_grant'
      ? `${label} ${step} failed: the refresh token was revoked or has expired.${revokedHint ? ` ${revokedHint}` : ''}`
      : `${label} ${step} failed (HTTP ${response.status})${code ? `: ${code}` : ''}${detail ? ` - ${truncate(detail)}` : ''}`;
  return Object.assign(new Error(message), { step, status: response.status, code });
};

const networkError = (label, step, error) =>
  Object.assign(
    error?.name === 'TimeoutError' || error?.name === 'AbortError'
      ? new Error(`${label} ${step} timed out`)
      : new Error(`${label} ${step} failed: ${error?.message || 'network error'}`),
    { step, status: 0 }
  );

/** A fetch wrapper with a time limit that turns network failures into tagged errors. */
const createCaller = ({ label, fetchImpl = fetch, timeoutMs = 15000 }) => async (step, url, init) => {
  try {
    return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw networkError(label, step, error);
  }
};

/**
 * True when the provider refused the user's permission itself (revoked, expired, not allowed),
 * which means the message was certainly not sent. Only then is it safe to send the report
 * another way without risking a duplicate. Timeouts, rate limits and server errors are not.
 */
const connectionRejected = (error) =>
  (error?.step === 'sign-in' && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) ||
  (error?.step === 'send' && (error.status === 401 || error.status === 403));

/** Reads the payload of a JWT without checking its signature. Only for tokens received directly from the provider over TLS. */
const decodeJwtPayload = (token) => {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
};

const formBody = (fields) => new URLSearchParams(fields).toString();

module.exports = { providerError, networkError, createCaller, connectionRejected, decodeJwtPayload, formBody };
