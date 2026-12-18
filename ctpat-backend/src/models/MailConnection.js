const mongoose = require('mongoose');

/**
 * A user's permission for the app to send reports from their own mailbox.
 * The refresh token is stored only encrypted (see services/TokenCipher.js).
 */
const mailConnectionSchema = new mongoose.Schema(
  {
    // Supabase user id (JWT `sub`). One connection per user.
    userId: { type: String, required: true, unique: true },
    provider: { type: String, enum: ['google', 'microsoft'], required: true },
    email: { type: String, required: true },
    encryptedRefreshToken: { type: String, required: true },
    // revoked: the provider stopped accepting the permission (access removed, password changed).
    status: { type: String, enum: ['active', 'revoked'], default: 'active' },
    connectedAt: { type: Date, default: Date.now },
    lastUsedAt: { type: Date },
  },
  { timestamps: true }
);

/**
 * One sign-in in progress: ties the provider's answer to the user who started it.
 * Used once, and deleted automatically when it expires.
 */
const oauthStateSchema = new mongoose.Schema({
  // Only a hash of the state is stored; the state itself travels in the sign-in link.
  stateHash: { type: String, required: true, unique: true },
  userId: { type: String, required: true },
  userEmail: { type: String, required: true },
  provider: { type: String, required: true },
  encryptedVerifier: { type: String, required: true },
  returnUrl: { type: String, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});

const MailConnection = mongoose.models.MailConnection || mongoose.model('MailConnection', mailConnectionSchema);
const OAuthState = mongoose.models.OAuthState || mongoose.model('OAuthState', oauthStateSchema);

/** The operations MailConnectionService needs, backed by MongoDB. */
const mongoConnectionStore = {
  get: (userId) => MailConnection.findOne({ userId }).lean(),
  save: (record) => MailConnection.findOneAndUpdate({ userId: record.userId }, { $set: record }, { upsert: true, returnDocument: 'after' }).lean(),
  update: (userId, changes) => MailConnection.updateOne({ userId }, { $set: changes }),
  remove: (userId) => MailConnection.deleteOne({ userId }),
};

const mongoStateStore = {
  put: (record) => OAuthState.create(record),
  /** Returns the record and deletes it in one step, so a state can never be used twice. */
  take: (stateHash, now) => OAuthState.findOneAndDelete({ stateHash, expiresAt: { $gt: now } }).lean(),
};

module.exports = { MailConnection, OAuthState, mongoConnectionStore, mongoStateStore };
