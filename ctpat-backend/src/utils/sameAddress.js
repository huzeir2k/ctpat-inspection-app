/** True when both are the same email address, ignoring case and surrounding spaces. Empty never matches. */
const sameAddress = (a, b) => Boolean(a && b) && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

module.exports = { sameAddress };
