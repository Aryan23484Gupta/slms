import { Notification, User, Library } from '../models/index.js';
import { config } from '../config/env.js';
import { isEmailEnabled, sendEmail, renderEmail } from './email.js';
import { isSmsEnabled, sendSms } from './sms.js';
import { isPushEnabled, pushNotificationDocs } from './push.js';

async function deliverExternal(docs, { wantEmail, wantSms, libraryName }) {
  const users = await User.find({ _id: { $in: docs.map((d) => d.recipient) } })
    .select('email mobile name notificationPrefs')
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  for (const doc of docs) {
    const user = byId.get(String(doc.recipient));
    if (!user) continue;
    const update = {};
    if (wantEmail && user.notificationPrefs?.email !== false) {
      const link = doc.link ? `${config.clientUrl}${doc.link}` : undefined;
      const result = await sendEmail({
        to: user.email,
        subject: libraryName ? `${doc.title} - ${libraryName}` : doc.title,
        text: `Hi ${user.name},\n\n${doc.message}${link ? `\n\nOpen: ${link}` : ''}\n\n${libraryName || 'Smart Library'}`,
        html: renderEmail({ heading: doc.title, body: `Hi ${user.name},\n\n${doc.message}`, actionUrl: link, actionLabel: 'Open Smart Library', footer: libraryName }),
      });
      update['channels.email'] = result.status;
    }
    if (wantSms && user.notificationPrefs?.sms !== false) {
      const result = await sendSms({ to: user.mobile, message: `${libraryName ? `${libraryName}: ` : ''}${doc.title}. ${doc.message}` });
      update['channels.sms'] = result.status;
    }
    if (Object.keys(update).length) await Notification.updateOne({ _id: doc._id }, { $set: update });
  }
}

/**
 * Creates in-app notifications and (optionally) sends them by email/SMS/mobile push according to
 * the platform configuration, the library's notification settings and each user's preferences.
 */
export async function notify({ library, recipients, type = 'system', title, message, link, announcement, email = true, sms = false, push = true }) {
  const ids = [...new Set((recipients || []).filter(Boolean).map((r) => String(r._id ?? r)))];
  if (!ids.length) return [];
  const libraryId = library?._id ?? library;
  const docs = await Notification.insertMany(ids.map((recipient) => ({ library: libraryId, recipient, type, title, message, link, ...(announcement ? { announcement: announcement._id ?? announcement } : {}) })));

  let lib = library?.settings ? library : null;
  if (!lib && libraryId) lib = await Library.findById(libraryId).select('name settings').lean();
  const wantEmail = email && isEmailEnabled() && (lib ? lib.settings?.notifyEmail !== false : true);
  const wantSms = sms && isSmsEnabled() && (lib ? Boolean(lib.settings?.notifySms) : false);

  const wantPush = push && isPushEnabled();

  if (wantEmail || wantSms || wantPush) {
    const job = async () => {
      if (wantPush) await pushNotificationDocs(docs);
      if (wantEmail || wantSms) await deliverExternal(docs, { wantEmail, wantSms, libraryName: lib?.name });
    };
    const run = () => job().catch((err) => console.error('[notify] delivery failed', err.message));
    if (config.isTest) await run();
    else setImmediate(run);
  }
  return docs;
}

export async function notifyLibrarians(libraryId, payload) {
  const staff = await User.find({ library: libraryId, role: 'librarian', isActive: true }).select('_id').lean();
  return notify({ ...payload, library: libraryId, recipients: staff });
}
