// Push notifications for the SLMS mobile app through the Expo push service.
// Off unless PUSH_PROVIDER=expo. Delivery problems are logged and never break the request that
// created the notification.
import { Notification, User } from '../models/index.js';
import { config } from '../config/env.js';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
export const MAX_TOKENS_PER_USER = 5;
const BATCH_SIZE = 100; // Expo accepts at most 100 messages per request
const TOKEN_RE = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,}\]$/;

export const isPushEnabled = () => config.push.provider === 'expo';
export const isValidPushToken = (token) => typeof token === 'string' && token.length <= 200 && TOKEN_RE.test(token);

/** Links a device to an account. A device belongs to one account at a time. */
export async function savePushToken(userId, token, platform) {
  await User.updateMany({ _id: { $ne: userId }, 'pushTokens.token': token }, { $pull: { pushTokens: { token } } });
  await User.updateOne({ _id: userId }, { $pull: { pushTokens: { token } } });
  await User.updateOne(
    { _id: userId },
    { $push: { pushTokens: { $each: [{ token, platform, updatedAt: new Date() }], $slice: -MAX_TOKENS_PER_USER } } },
  );
}

export async function removePushToken(userId, token) {
  await User.updateOne({ _id: userId }, { $pull: { pushTokens: { token } } });
}

/** One message per device. `owners[i]` is the notification id that message i belongs to. */
export function buildMessages(docs, usersById) {
  const messages = [];
  const owners = [];
  for (const doc of docs) {
    const user = usersById.get(String(doc.recipient));
    for (const { token } of user?.pushTokens || []) {
      messages.push({
        to: token,
        title: doc.title,
        body: doc.message,
        data: { notificationId: String(doc._id), link: doc.link || null, type: doc.type },
        sound: 'default',
        channelId: 'default',
        priority: 'high',
      });
      owners.push(String(doc._id));
    }
  }
  return { messages, owners };
}

/** Sends up to 100 messages. Returns the index of every accepted message and tokens Expo says are dead. */
export async function sendBatch(messages, { fetchImpl = fetch, accessToken = config.push.expoAccessToken } = {}) {
  const response = await fetchImpl(EXPO_PUSH_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Expo push service responded with HTTP ${response.status}`);
  const body = await response.json();
  const tickets = Array.isArray(body?.data) ? body.data : [];
  const accepted = [];
  const dead = [];
  tickets.forEach((ticket, i) => {
    if (ticket?.status === 'ok') accepted.push(i);
    else if (ticket?.details?.error === 'DeviceNotRegistered' && messages[i]) dead.push(messages[i].to);
  });
  return { accepted, dead };
}

/**
 * Sends the given notification documents to their recipients' devices and records the result in
 * `channels.push` ('sent' when at least one device accepted it). Never throws.
 */
export async function pushNotificationDocs(docs, options = {}) {
  if (!docs.length || (!isPushEnabled() && !options.force)) return { sent: 0, failed: 0 };
  try {
    const users = await User.find({
      _id: { $in: docs.map((d) => d.recipient) },
      isActive: true,
      'notificationPrefs.push': { $ne: false },
      'pushTokens.0': { $exists: true },
    })
      .select('+pushTokens')
      .lean();
    const { messages, owners } = buildMessages(docs, new Map(users.map((u) => [String(u._id), u])));
    if (!messages.length) return { sent: 0, failed: 0 };

    const delivered = new Set();
    const attempted = new Set(owners);
    const dead = [];
    for (let start = 0; start < messages.length; start += BATCH_SIZE) {
      const batch = messages.slice(start, start + BATCH_SIZE);
      try {
        const result = await sendBatch(batch, options);
        result.accepted.forEach((i) => delivered.add(owners[start + i]));
        dead.push(...result.dead);
      } catch (err) {
        console.error('[push] delivery failed:', err.message);
      }
    }
    if (dead.length) await User.updateMany({ 'pushTokens.token': { $in: dead } }, { $pull: { pushTokens: { token: { $in: dead } } } });

    const failedIds = [...attempted].filter((id) => !delivered.has(id));
    if (delivered.size) await Notification.updateMany({ _id: { $in: [...delivered] } }, { $set: { 'channels.push': 'sent' } });
    if (failedIds.length) await Notification.updateMany({ _id: { $in: failedIds } }, { $set: { 'channels.push': 'failed' } });
    return { sent: delivered.size, failed: failedIds.length };
  } catch (err) {
    console.error('[push] could not send notifications:', err.message);
    return { sent: 0, failed: docs.length };
  }
}
