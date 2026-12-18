import mongoose from 'mongoose';

const { Schema } = mongoose;

export const DEVICE_MODES = Object.freeze(['adms', 'bridge']);
export const PUNCH_RESULTS = Object.freeze(['check-in', 'check-out', 'duplicate', 'unmatched', 'rejected', 'stale', 'error']);

/**
 * A fingerprint attendance machine (eSSL / ZKTeco) registered by a librarian.
 *
 *  - adms:   the device pushes punches itself to /iclock/cdata (ADMS / "Cloud Server" setting). It is
 *            identified by its serial number, which must be registered to exactly one library.
 *  - bridge: a small program on the library PC reads punches from the device on the LAN (port 4370)
 *            and uploads them to /api/biometric/bridge/punches with the device's bridge key.
 */
const attendanceDeviceSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    serialNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40, match: /^[A-Z0-9-]{4,40}$/ },
    mode: { type: String, enum: DEVICE_MODES, default: 'adms' },
    isActive: { type: Boolean, default: true },
    // Bridge key: SHA-256 hash of the secret shown once when the device is added (or the key is reset).
    bridgeKeyHash: { type: String, select: false },
    bridgeKeyHint: String, // last 4 characters, to tell keys apart
    lastSeenAt: Date,
    lastPunchAt: Date,
    lastIp: String,
    punchCount: { type: Number, default: 0 },
    deviceInfo: { type: Schema.Types.Mixed }, // what the device reported (firmware, push version)
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
// A serial number belongs to one library only (devices are found by serial number on push).
attendanceDeviceSchema.index({ serialNumber: 1 }, { unique: true });
attendanceDeviceSchema.index({ library: 1, createdAt: -1 });
attendanceDeviceSchema.set('toJSON', {
  versionKey: false,
  transform(doc, ret) {
    delete ret.bridgeKeyHash;
    return ret;
  },
});

/**
 * Every punch received from a device, with what SLMS did with it. Makes uploads idempotent (a device
 * or bridge that sends the same log twice changes nothing) and lets the librarian see unmatched IDs.
 */
const devicePunchSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    device: { type: Schema.Types.ObjectId, ref: 'AttendanceDevice', required: true },
    deviceUserId: { type: String, required: true, trim: true, maxlength: 24 },
    punchTime: { type: Date, required: true },
    verifyType: String, // fingerprint / face / card / password, as reported by the device
    source: { type: String, enum: DEVICE_MODES, required: true },
    result: { type: String, enum: PUNCH_RESULTS, required: true },
    message: { type: String, maxlength: 300 },
    code: String,
    student: { type: Schema.Types.ObjectId, ref: 'User' },
    attendance: { type: Schema.Types.ObjectId, ref: 'Attendance' },
    createdAt: { type: Date, default: Date.now, expires: 90 * 24 * 3600 },
  },
  { versionKey: false },
);
devicePunchSchema.index({ device: 1, deviceUserId: 1, punchTime: 1 }, { unique: true });
devicePunchSchema.index({ library: 1, createdAt: -1 });
devicePunchSchema.index({ library: 1, student: 1, punchTime: -1 });

export const AttendanceDevice = mongoose.model('AttendanceDevice', attendanceDeviceSchema, 'attendanceDevices');
export const DevicePunch = mongoose.model('DevicePunch', devicePunchSchema, 'devicePunches');
