import { AuditLog } from '../models/index.js';

/** Records a security-relevant action. Never throws - auditing must not break the request. */
export async function audit(req, action, { entityType, entityId, details, library, actor } = {}) {
  try {
    const who = actor || req?.user;
    await AuditLog.create({
      library: library ?? req?.libraryId ?? who?.library ?? undefined,
      actor: who?._id,
      actorRole: who?.role,
      action,
      entityType,
      entityId,
      details,
      ip: req?.ip,
      userAgent: req?.get?.('user-agent')?.slice(0, 200),
    });
  } catch (err) {
    console.error('[audit] failed to record', action, err.message);
  }
}
