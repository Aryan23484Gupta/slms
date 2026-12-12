import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * QR scans the librarian app saved while it had no internet and sent later (POST /attendance/sync).
 * `clientId` is the id the phone gave the scan, so a scan sent twice (lost reply, retry) is recorded
 * once: the second time the saved `result` is returned. Old entries expire after 30 days.
 */
const offlineScanSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    clientId: { type: String, required: true },
    scannedAt: Date,
    syncedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    status: { type: String, enum: ['processing', 'done'], default: 'processing' },
    result: Schema.Types.Mixed,
  },
  { timestamps: true, versionKey: false },
);
offlineScanSchema.index({ library: 1, clientId: 1 }, { unique: true });
offlineScanSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

export const OfflineScan = mongoose.model('OfflineScan', offlineScanSchema, 'offline_scans');
