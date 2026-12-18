/**
 * Typed signatures: what is allowed, and how they are stored (base64 of UTF-8 text).
 * Keep this file free of imports so it can be unit-tested on its own
 * (e2e/unit/signatureText.test.js).
 */

// The same rules as the server (submissionValidator.js): its PDF font has no other letters.
export const SIGNATURE_MAX_LENGTH = 40;
const PRINTABLE = /^[\x20-\x7E\u00A0-\u00FF]+$/;

/** One line, single spaces, and "é" as one character even if the keyboard sent "e" plus an accent. */
export const normalizeSignatureText = (text: string): string => text.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Returns an error message, or null when the (normalized) text can be printed on the form. */
export const validateSignatureText = (text: string): string | null => {
  if (!text) return 'Please enter your signature text';
  if (text.length > SIGNATURE_MAX_LENGTH) return `Your signature can have at most ${SIGNATURE_MAX_LENGTH} characters.`;
  if (!PRINTABLE.test(text)) {
    return 'Your signature has characters that cannot be printed on the form. Upload a photo of your signature instead.';
  }
  return null;
};

// btoa and atob only handle single bytes, so the text goes through its UTF-8 bytes.
export const encodeSignatureText = (text: string): string =>
  btoa(encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))));

export const decodeSignatureText = (base64: string): string => {
  const bytes = atob(base64);
  try {
    return decodeURIComponent(
      Array.from(bytes, (byte) => `%${byte.charCodeAt(0).toString(16).padStart(2, '0')}`).join('')
    );
  } catch {
    // Saved on a phone by an older version, which stored accented letters as single bytes.
    return bytes;
  }
};
