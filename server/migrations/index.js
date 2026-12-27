import { config } from '../config/env.js';

/*
 * Small, idempotent data/index migrations that run on every start (each is a no-op once applied).
 *
 *  after the schema indexes are built (connectDB):
 *    - recent activity TTL (auditLogs.createdAt, RECENT_ACTIVITY_TTL_DAYS days): created here rather
 *      than in the schema so a changed number of days is applied with collMod instead of failing;
 *    - student re-registration: back-fill enrollment.status = 'active' on old student accounts and drop
 *      the old role-only unique indexes on (library, email) / (library, mobile). The replacements
 *      (student_email_per_library / student_mobile_per_library) ignore removed students;
 *    - joining date: older student accounts get joinedAt = the day the account was made.
 */

async function indexesOf(db, collection) {
  try {
    return await db.collection(collection).indexes();
  } catch (err) {
    if (err?.codeName === 'NamespaceNotFound' || err?.code === 26) return [];
    throw err;
  }
}

/** TTL index on auditLogs.createdAt: created, or its number of days changed in place (collMod). */
export async function ensureRecentActivityTtl(db, days = config.recentActivityTtlDays) {
  const seconds = days * 24 * 3600;
  const ttl = (await indexesOf(db, 'auditLogs')).find((i) => i.name === 'recent_activity_ttl');
  if (!ttl) {
    await db.collection('auditLogs').createIndex({ createdAt: 1 }, { name: 'recent_activity_ttl', expireAfterSeconds: seconds });
  } else if (ttl.expireAfterSeconds !== seconds) {
    await db.command({ collMod: 'auditLogs', index: { name: 'recent_activity_ttl', expireAfterSeconds: seconds } });
    if (!config.isTest) console.log(`[migrate] recent activity now kept ${days} days`);
  }
}

const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Sponsor ads created before duplicate protection get their dedupe key (a duplicate pair keeps one). */
async function backfillAdDedupeKeys(db) {
  const ads = db.collection('localads');
  const missing = await ads.find({ dedupeKey: { $exists: false } }).project({ sponsor: 1, title: 1, link: 1 }).toArray();
  for (const ad of missing) {
    const key = `${norm(ad.sponsor)}|${norm(ad.title)}|${norm(ad.link).replace(/\/+$/, '')}`;
    try {
      await ads.updateOne({ _id: ad._id }, { $set: { dedupeKey: key } });
    } catch (err) {
      if (err?.code !== 11000) throw err; // an identical active ad already has this key: leave this one unset
    }
  }
}

const OLD_STUDENT_INDEXES = ['library_1_email_1', 'library_1_mobile_1'];

export async function runPostIndexMigrations(db) {
  await ensureRecentActivityTtl(db);
  await backfillAdDedupeKeys(db);
  const users = db.collection('users');
  const filled = await users.updateMany({ role: 'student', 'enrollment.status': { $exists: false } }, { $set: { 'enrollment.status': 'active' } });
  if (filled.modifiedCount && !config.isTest) console.log(`[migrate] enrollment.status set on ${filled.modifiedCount} older student accounts`);
  const joined = await users.updateMany({ role: 'student', joinedAt: { $exists: false } }, [{ $set: { joinedAt: '$createdAt' } }]);
  if (joined.modifiedCount && !config.isTest) console.log(`[migrate] joining date set on ${joined.modifiedCount} older student accounts`);
  const existing = await indexesOf(db, 'users');
  for (const name of OLD_STUDENT_INDEXES) {
    const idx = existing.find((i) => i.name === name);
    // Only drop the old role-only version; the new ones have their own names.
    if (idx && !idx.partialFilterExpression?.['enrollment.status']) {
      await users.dropIndex(name);
      if (!config.isTest) console.log(`[migrate] dropped old unique index users.${name} (removed students can now register again)`);
    }
  }
}
