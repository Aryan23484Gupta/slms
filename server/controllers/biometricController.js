import { AttendanceDevice, DevicePunch, PUNCH_RESULTS, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { config } from '../config/env.js';
import { bridgeKeyMatches, DEFAULT_DEBOUNCE_SECONDS, findAdmsDevice, newBridgeKey, parseAttlog, parseDeviceTime, processPunches } from '../services/biometric.js';
import { Library } from '../models/index.js';

// ---------------------------------------------------------------- librarian: settings and devices

/** Where devices should send data. ADMS devices take a host + port; most cannot follow redirects. */
function serverInfo(req) {
  const base = (process.env.ADMS_PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  let host = '';
  let port = '';
  try {
    const u = new URL(base);
    host = u.hostname;
    port = u.port || (u.protocol === 'https:' ? '443' : '80');
  } catch {
    /* keep empty */
  }
  return { baseUrl: base, admsHost: host, admsPort: port, admsPath: '/iclock/cdata', bridgeUploadUrl: `${base}/api/biometric/bridge/punches` };
}

const settingsView = (library) => ({
  enabled: library.biometric?.enabled === true,
  matchBy: library.biometric?.matchBy === 'fingerprintId' ? 'fingerprintId' : 'memberNo',
  debounceSeconds: library.biometric?.debounceSeconds || DEFAULT_DEBOUNCE_SECONDS,
});

const deviceView = (d) => {
  const o = typeof d.toJSON === 'function' ? d.toJSON() : { ...d };
  delete o.bridgeKeyHash;
  const seen = o.lastSeenAt ? new Date(o.lastSeenAt) : null;
  return { ...o, online: Boolean(seen && Date.now() - seen.getTime() < 10 * 60_000) };
};

/** GET /biometric - settings, devices and the server address to type into the device. */
export async function overview(req, res) {
  const devices = await AttendanceDevice.find({ library: req.libraryId }).sort({ createdAt: -1 });
  const since = new Date(Date.now() - 24 * 3600_000);
  const last24h = await DevicePunch.aggregate([{ $match: { library: req.library._id, createdAt: { $gte: since } } }, { $group: { _id: '$result', count: { $sum: 1 } } }]);
  return sendSuccess(res, {
    settings: settingsView(req.library),
    devices: devices.map(deviceView),
    server: serverInfo(req),
    last24h: Object.fromEntries(last24h.map((r) => [r._id, r.count])),
    canEdit: !req.library.owner || String(req.library.owner) === String(req.user._id),
  });
}

/** PUT /biometric/settings { enabled, matchBy, debounceSeconds } (owner only) */
export async function updateSettings(req, res) {
  const b = req.body || {};
  const library = await Library.findById(req.libraryId);
  if (b.enabled !== undefined) library.set('biometric.enabled', b.enabled === true);
  if (b.matchBy !== undefined) library.set('biometric.matchBy', b.matchBy);
  if (b.debounceSeconds !== undefined) library.set('biometric.debounceSeconds', Number(b.debounceSeconds));
  await library.save();
  await audit(req, 'biometric.settings_updated', { entityType: 'Library', entityId: library._id, details: settingsView(library) });
  return sendSuccess(res, settingsView(library), 'Fingerprint settings saved');
}

/** POST /biometric/devices { name, serialNumber, mode } - the bridge key is returned ONCE. */
export async function addDevice(req, res) {
  const b = req.body || {};
  const serialNumber = String(b.serialNumber).trim().toUpperCase();
  if (await AttendanceDevice.exists({ serialNumber })) {
    throw ApiError.conflict('A device with this serial number is already registered (it can belong to only one library)', { code: 'DUPLICATE_DEVICE' });
  }
  const key = newBridgeKey();
  let device;
  try {
    device = await AttendanceDevice.create({
      library: req.libraryId,
      name: String(b.name).trim(),
      serialNumber,
      mode: b.mode || 'adms',
      bridgeKeyHash: key.hash,
      bridgeKeyHint: key.hint,
      createdBy: req.user._id,
    });
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('A device with this serial number is already registered', { code: 'DUPLICATE_DEVICE' });
    throw err;
  }
  await audit(req, 'biometric.device_added', { entityType: 'AttendanceDevice', entityId: device._id, details: { serialNumber, mode: device.mode } });
  return sendSuccess(res, { device: deviceView(device), bridgeKey: key.key, server: serverInfo(req) }, 'Device added', 201);
}

async function ownDevice(req) {
  const device = await AttendanceDevice.findOne({ _id: req.params.id, library: req.libraryId });
  if (!device) throw ApiError.notFound('Device not found');
  return device;
}

/** PATCH /biometric/devices/:id { name, isActive, mode } */
export async function updateDevice(req, res) {
  const device = await ownDevice(req);
  const b = req.body || {};
  if (b.name !== undefined) device.name = String(b.name).trim();
  if (b.isActive !== undefined) device.isActive = b.isActive === true;
  if (b.mode !== undefined) device.mode = b.mode;
  await device.save();
  await audit(req, 'biometric.device_updated', { entityType: 'AttendanceDevice', entityId: device._id, details: { isActive: device.isActive, mode: device.mode } });
  return sendSuccess(res, deviceView(device), 'Device updated');
}

/** POST /biometric/devices/:id/key - new bridge key (the old one stops working at once). */
export async function resetDeviceKey(req, res) {
  const device = await ownDevice(req);
  const key = newBridgeKey();
  device.bridgeKeyHash = key.hash;
  device.bridgeKeyHint = key.hint;
  await device.save();
  await audit(req, 'biometric.device_key_reset', { entityType: 'AttendanceDevice', entityId: device._id });
  return sendSuccess(res, { device: deviceView(device), bridgeKey: key.key }, 'New bridge key created. Update it in the bridge program on the library PC.');
}

/** DELETE /biometric/devices/:id - punch history stays until it expires (90 days). */
export async function removeDevice(req, res) {
  const device = await ownDevice(req);
  await AttendanceDevice.deleteOne({ _id: device._id });
  await audit(req, 'biometric.device_removed', { entityType: 'AttendanceDevice', entityId: device._id, details: { serialNumber: device.serialNumber } });
  return sendSuccess(res, { _id: device._id }, 'Device removed');
}

/** GET /biometric/punches?result=&device= - what each punch did (newest first). */
export async function listPunches(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 30, maxLimit: 100 });
  const filter = { library: req.library._id };
  if (PUNCH_RESULTS.includes(req.query.result)) filter.result = req.query.result;
  if (req.query.device) filter.device = req.query.device;
  const [items, total] = await Promise.all([
    DevicePunch.find(filter).sort({ punchTime: -1 }).skip(skip).limit(limit).populate('student', 'name memberNo').populate('device', 'name serialNumber').lean(),
    DevicePunch.countDocuments(filter),
  ]);
  return sendPaginated(res, items, { page, limit, total });
}

/** PUT /biometric/students/:id { fingerprintId } - the user number enrolled on the device ('' clears it). */
export async function setStudentFingerprint(req, res) {
  const id = req.body?.fingerprintId ? String(req.body.fingerprintId).trim().replace(/^0+(?=\d)/, '') : '';
  const student = await User.findOne({ _id: req.params.id, library: req.libraryId, role: 'student' });
  if (!student) throw ApiError.notFound('Student not found');
  if (id && (await User.exists({ _id: { $ne: student._id }, library: req.libraryId, role: 'student', 'enrollment.status': { $ne: 'removed' }, fingerprintId: id }))) {
    throw ApiError.conflict(`Fingerprint ID ${id} is already used by another student`, { code: 'DUPLICATE_FINGERPRINT_ID' });
  }
  try {
    await User.updateOne({ _id: student._id }, id ? { $set: { fingerprintId: id } } : { $unset: { fingerprintId: 1 } });
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict(`Fingerprint ID ${id} is already used by another student`, { code: 'DUPLICATE_FINGERPRINT_ID' });
    throw err;
  }
  await audit(req, 'biometric.student_id_set', { entityType: 'User', entityId: student._id, details: { fingerprintId: id || null } });
  return sendSuccess(res, { _id: student._id, fingerprintId: id || null }, id ? 'Fingerprint ID saved' : 'Fingerprint ID removed');
}

// ---------------------------------------------------------------- bridge program (library PC)

async function bridgeDevice(req) {
  const serial = String(req.get('x-device-serial') || req.body?.serialNumber || '').trim().toUpperCase();
  const auth = req.get('authorization') || '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : String(req.get('x-bridge-key') || '');
  const device = /^[A-Z0-9-]{4,40}$/.test(serial) ? await AttendanceDevice.findOne({ serialNumber: serial }).select('+bridgeKeyHash') : null;
  if (!device || !bridgeKeyMatches(device, key)) throw ApiError.unauthorized('Unknown device or wrong bridge key', { code: 'BAD_BRIDGE_KEY' });
  if (!device.isActive) throw ApiError.forbidden('This device is switched off in SLMS', { code: 'DEVICE_INACTIVE' });
  return device;
}

/** GET /biometric/bridge/ping - lets the bridge check its key and shows the library's timezone. */
export async function bridgePing(req, res) {
  const device = await bridgeDevice(req);
  const library = await Library.findById(device.library).select('name timezone biometric').lean();
  await AttendanceDevice.updateOne({ _id: device._id }, { $set: { lastSeenAt: new Date(), lastIp: req.ip } });
  return sendSuccess(res, { device: { name: device.name, serialNumber: device.serialNumber }, library: { name: library?.name, timezone: library?.timezone || 'Asia/Kolkata' }, enabled: library?.biometric?.enabled === true });
}

/** POST /biometric/bridge/punches { punches: [{ userId, time, verifyType }], deviceInfo } */
export async function bridgePunches(req, res) {
  const device = await bridgeDevice(req);
  const library = await Library.findById(device.library).select('timezone').lean();
  const tz = library?.timezone || 'Asia/Kolkata';
  const punches = [];
  let invalid = 0;
  for (const p of req.body.punches) {
    const userId = String(p?.userId ?? '').trim().replace(/^0+(?=\d)/, '');
    const time = parseDeviceTime(p?.time, tz);
    if (!/^\d{1,9}$/.test(userId) || !time) {
      invalid += 1;
      continue;
    }
    punches.push({ deviceUserId: userId, punchTime: time, verifyType: typeof p.verifyType === 'string' ? p.verifyType.slice(0, 20) : undefined });
  }
  if (req.body.deviceInfo && typeof req.body.deviceInfo === 'object' && !Array.isArray(req.body.deviceInfo)) {
    // Keep a few short text/number fields only (firmware, user count...), never arbitrary objects.
    const info = {};
    for (const [k, v] of Object.entries(req.body.deviceInfo).slice(0, 20)) {
      if (/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(k) && (typeof v === 'string' || typeof v === 'number')) info[k] = typeof v === 'string' ? v.slice(0, 100) : v;
    }
    await AttendanceDevice.updateOne({ _id: device._id }, { $set: { deviceInfo: info, lastIp: req.ip } }).catch(() => {});
  }
  const counts = await processPunches({ device, punches, source: 'bridge' });
  return sendSuccess(res, { ...counts, invalid }, 'Punches received');
}

// ---------------------------------------------------------------- ADMS / iClock push (the device itself)

const text = (res, body, status = 200) => res.status(status).type('text/plain').send(body);

function ipAllowed(req) {
  const list = config.biometric.admsAllowedIps;
  return !list.length || list.includes(req.ip);
}

/** GET /iclock/cdata?SN=...&options=all - handshake: tells the device what to send. */
export async function admsHandshake(req, res) {
  if (!ipAllowed(req)) return text(res, 'Forbidden', 403);
  const device = await findAdmsDevice(req.query.SN);
  if (!device) return text(res, 'Device not registered', 404);
  await AttendanceDevice.updateOne(
    { _id: device._id },
    { $set: { lastSeenAt: new Date(), lastIp: req.ip, deviceInfo: { pushver: String(req.query.pushver || '').slice(0, 20), language: String(req.query.language || '').slice(0, 10) } } },
  );
  const lines = [
    `GET OPTION FROM: ${device.serialNumber}`,
    'ATTLOGStamp=None',
    'OPERLOGStamp=9999',
    'ATTPHOTOStamp=None',
    'ErrorDelay=30',
    'Delay=10',
    'TransTimes=00:00;14:05',
    'TransInterval=1',
    'TransFlag=TransData AttLog',
    'Realtime=1',
    'Encrypt=None',
  ];
  return text(res, `${lines.join('\n')}\n`);
}

/** POST /iclock/cdata?SN=...&table=ATTLOG - punches (other tables are acknowledged and ignored). */
export async function admsUpload(req, res) {
  if (!ipAllowed(req)) return text(res, 'Forbidden', 403);
  const device = await findAdmsDevice(req.query.SN);
  if (!device) return text(res, 'Device not registered', 404);
  const table = String(req.query.table || '').toUpperCase();
  if (table !== 'ATTLOG') {
    await AttendanceDevice.updateOne({ _id: device._id }, { $set: { lastSeenAt: new Date(), lastIp: req.ip } });
    return text(res, 'OK');
  }
  const library = await Library.findById(device.library).select('timezone').lean();
  const punches = parseAttlog(typeof req.body === 'string' ? req.body : '', library?.timezone || 'Asia/Kolkata').slice(0, 2000);
  const counts = await processPunches({ device, punches, source: 'adms' });
  await AttendanceDevice.updateOne({ _id: device._id }, { $set: { lastIp: req.ip } });
  return text(res, `OK: ${counts.received}`);
}

/** GET /iclock/getrequest - the device polls for commands; SLMS sends none. */
export async function admsPoll(req, res) {
  if (!ipAllowed(req)) return text(res, 'Forbidden', 403);
  const device = await findAdmsDevice(req.query.SN);
  if (!device) return text(res, 'Device not registered', 404);
  await AttendanceDevice.updateOne({ _id: device._id }, { $set: { lastSeenAt: new Date(), lastIp: req.ip } });
  return text(res, 'OK');
}

/** POST /iclock/devicecmd - command results (none are sent). */
export const admsCommandReply = (req, res) => text(res, 'OK');
