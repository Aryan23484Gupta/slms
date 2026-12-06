import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * Short-lived mutual-exclusion locks (works on standalone MongoDB, where multi-document transactions
 * are unavailable). Inserting the _id acquires the lock; deleting it releases it. The TTL index removes
 * locks left behind by a crashed process.
 */
const lockSchema = new Schema(
  {
    _id: String,
    owner: String,
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);
lockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Lock = mongoose.model('Lock', lockSchema, 'locks');
