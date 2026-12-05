import { MembershipEvent } from '../models/index.js';

/**
 * Appends to a student's membership history. Like the audit log it never throws: a failed history
 * write must not undo the business action that already succeeded.
 */
export async function recordMembershipEvent({ library, student, membership, payment, type, actor, reason, details }) {
  try {
    await MembershipEvent.create({
      library: library?._id ?? library,
      student: student?._id ?? student,
      membership: membership?._id ?? membership,
      payment: payment?._id ?? payment,
      type,
      actor: actor?._id,
      actorRole: actor?.role,
      actorName: actor?.name,
      reason: reason ? String(reason).slice(0, 300) : undefined,
      details,
    });
  } catch (err) {
    console.error('[membership-events] failed to record', type, err.message);
  }
}

export function listMembershipEvents({ library, student, types, limit = 100 }) {
  const filter = { library: library?._id ?? library };
  if (student) filter.student = student?._id ?? student;
  if (types?.length) filter.type = { $in: types };
  return MembershipEvent.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
}
