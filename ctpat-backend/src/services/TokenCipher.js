/**
 * Encrypts secrets kept in the database (users' mailbox refresh tokens, sign-in verifiers)
 * with AES-256-GCM.
 *
 * The key comes only from the server's environment (MAIL_TOKEN_KEY: 32 random bytes, base64),
 * so a copy of the database alone reveals no token. Each value is bound to its owner's user id
 * (authenticated data): a value copied onto another user's record will not decrypt.
 *
 * Generate a key with:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 */

const crypto = require('node:crypto');

const VERSION = 'v1';

const parseKey = (value) => {
  const key = Buffer.from(String(value || ''), 'base64');
  if (key.length !== 32) throw new Error('MAIL_TOKEN_KEY must be 32 random bytes, base64-encoded');
  return key;
};

/** @param {string} keyBase64 */
const createTokenCipher = (keyBase64) => {
  const key = parseKey(keyBase64);

  return {
    /** @param {string} plaintext @param {string} ownerId */
    encrypt(plaintext, ownerId) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(String(ownerId)));
      const data = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
      return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
    },

    /** Throws if the value was changed, belongs to another owner, or was made with another key. */
    decrypt(stored, ownerId) {
      const [version, iv, tag, data] = String(stored).split(':');
      if (version !== VERSION || !iv || !tag || !data) throw new Error('Unreadable encrypted value');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
      decipher.setAAD(Buffer.from(String(ownerId)));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
    },
  };
};

module.exports = { createTokenCipher };
