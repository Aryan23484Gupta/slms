import { Library, Payment, StudentMembership, User } from '../models/index.js';
import { config } from '../config/env.js';
import { DAY_MS, formatDate } from '../utils/dates.js';
import { closeAllStaleSessions } from './attendance.js';
import { notify } from './notifications.js';
import { releaseReservationIfUnused, reserveSeatForMembership } from './seats.js';
import { syncStudentMembership } from './memberships.js';

const BATCH = 500;
const libraryCache = new Map();

async function getLibrary(id) {
  const key = String(id);
  if (!libraryCache.has(key)) libraryCache.set(key, await Library.findById(id));
  return libraryCache.get(key);
}

const hasFollowUp = (studentId, now) =>
  StudentMembership.exists({ student: studentId, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: now } });

export async function activateUpcoming(now = new Date()) {
  const due = await StudentMembership.find({ status: 'upcoming', startDate: { $lte: now } }).limit(BATCH);
  for (const m of due) {
    m.status = m.endDate < now ? 'expired' : 'active';
    await m.save();
    const library = await getLibrary(m.library);
    if (library && m.status === 'active' && m.planSnapshot?.seatType === 'fixed') {
      const student = await User.findById(m.student);
      const seat = student ? await reserveSeatForMembership({ library, student, membership: m }) : null;
      if (seat) {
        m.seat = seat._id;
        await m.save();
      }
    }
    await syncStudentMembership(m.student, now);
  }
  return due.length;
}

export async function expireMemberships(now = new Date()) {
  const due = await StudentMembership.find({ status: 'active', endDate: { $lt: now } }).limit(BATCH);
  for (const m of due) {
    m.status = 'expired';
    await m.save();
    await releaseReservationIfUnused({ libraryId: m.library, studentId: m.student });
    await syncStudentMembership(m.student, now);
    const library = await getLibrary(m.library);
    if (!m.expiredNotifiedAt && !(await hasFollowUp(m.student, now))) {
      await notify({
        library,
        recipients: [m.student],
        type: 'membership_expiry',
        title: 'Membership expired',
        message: `Your ${m.planSnapshot?.name || ''} plan expired on ${formatDate(m.endDate, library?.timezone)}. Renew it to keep using the library.`,
        link: '/student/membership',
        sms: true,
      });
      m.expiredNotifiedAt = now;
      await m.save();
    }
  }
  return due.length;
}

export async function sendExpiryReminders(now = new Date()) {
  const due = await StudentMembership.find({
    status: 'active',
    reminderSentAt: null,
    endDate: { $gte: now, $lte: new Date(now.getTime() + 30 * DAY_MS) },
  }).limit(BATCH);
  let sent = 0;
  for (const m of due) {
    const library = await getLibrary(m.library);
    const days = library?.settings?.expiryReminderDays ?? 3;
    if (!library || days <= 0 || m.endDate - now > days * DAY_MS) continue;
    const followUp = await StudentMembership.exists({ student: m.student, status: { $in: ['upcoming', 'pending'] } });
    if (!followUp) {
      await notify({
        library,
        recipients: [m.student],
        type: 'membership_expiry',
        title: 'Membership expiring soon',
        message: `Your ${m.planSnapshot?.name || ''} plan expires on ${formatDate(m.endDate, library.timezone)}. Renew now to avoid interruption.`,
        link: '/student/membership',
        sms: true,
      });
      sent += 1;
    }
    m.reminderSentAt = now;
    await m.save();
  }
  return sent;
}

export async function sendPaymentReminders(now = new Date()) {
  const twoDaysAgo = new Date(now.getTime() - 2 * DAY_MS);
  const threeDaysAgo = new Date(now.getTime() - 3 * DAY_MS);
  const due = await Payment.find({
    status: 'pending',
    method: { $ne: 'online' },
    reminderCount: { $lt: 5 },
    $and: [
      { $or: [{ dueDate: { $lte: now } }, { dueDate: null, createdAt: { $lte: twoDaysAgo } }] },
      { $or: [{ reminderSentAt: null }, { reminderSentAt: { $lte: threeDaysAgo } }] },
    ],
  }).limit(BATCH);
  for (const p of due) {
    const library = await getLibrary(p.library);
    await notify({
      library,
      recipients: [p.student],
      type: 'payment_reminder',
      title: 'Payment reminder',
      message: `A payment of Rs. ${p.amount} for ${p.description || 'your membership'} is pending. Please pay at the library desk.`,
      link: '/student/payments',
    });
    p.reminderSentAt = now;
    p.reminderCount += 1;
    await p.save();
  }
  return due.length;
}

export async function runMaintenance(now = new Date()) {
  libraryCache.clear();
  const result = {
    activated: await activateUpcoming(now),
    expired: await expireMemberships(now),
    expiryReminders: await sendExpiryReminders(now),
    paymentReminders: await sendPaymentReminders(now),
    sessionsClosed: await closeAllStaleSessions(now),
  };
  libraryCache.clear();
  return result;
}

let timer = null;
let running = false;

/** In-process scheduler. With several API instances, enable it on exactly one (ENABLE_SCHEDULER). */
export function startScheduler() {
  if (!config.scheduler.enabled || timer) return;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const result = await runMaintenance();
      if (Object.values(result).some(Boolean)) console.log('[scheduler]', JSON.stringify(result));
    } catch (err) {
      console.error('[scheduler] run failed', err);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 5000).unref();
  timer = setInterval(run, config.scheduler.intervalMinutes * 60_000);
  timer.unref();
  console.log(`[scheduler] running every ${config.scheduler.intervalMinutes} min`);
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
