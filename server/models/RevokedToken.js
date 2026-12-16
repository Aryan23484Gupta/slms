import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * Sign-in tokens ended by "Log out" before they expire. Only the token's random id (jti) is kept, and
 * the TTL index deletes each entry once the token would have expired anyway.
 */
const revokedTokenSchema = new Schema(
  {
    _id: String, // the token's jti
    user: { type: Schema.Types.ObjectId, ref: 'User' },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);
revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RevokedToken = mongoose.model('RevokedToken', revokedTokenSchema, 'revokedTokens');
