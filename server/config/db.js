import mongoose from 'mongoose';
import { config } from './env.js';
import { runPostIndexMigrations } from '../migrations/index.js';

mongoose.set('strictQuery', true);

let transactionsSupported = false;

export async function connectDB(uri = config.mongoUri) {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    autoIndex: true,
    maxPoolSize: config.mongoMaxPoolSize,
    // Acknowledged by a majority of replica-set members (MongoDB Atlas): committed writes survive a failover.
    // Ignored by a standalone development server, where w:"majority" means the single node.
    writeConcern: { w: 'majority' },
    retryWrites: true,
  });
  // Make sure every index (including unique/partial ones used for race protection) exists before serving.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await ensureGuardIndexes();
  await runPostIndexMigrations(mongoose.connection.db);
  transactionsSupported = await detectTransactionSupport();
  if (!config.isTest) {
    const { host, port, name } = mongoose.connection;
    console.log(`MongoDB connected: ${host}:${port}/${name} (transactions ${transactionsSupported ? 'enabled' : 'unavailable: standalone server'})`);
  }
  return mongoose.connection;
}

/**
 * Unique indexes that enforce business rules added after data may already exist. If old data breaks the
 * rule the index can't be built: the server still starts and logs what to clean up (see DATABASE_AUDIT.md).
 */
const GUARD_INDEXES = [
  // At most one membership waiting for payment per student: two quick taps on "Request" (or two
  // librarians at once) can't create two pending memberships and two payments.
  { model: 'StudentMembership', key: { student: 1 }, options: { name: 'one_pending_membership_per_student', unique: true, partialFilterExpression: { status: 'pending' } } },
];

export async function ensureGuardIndexes() {
  for (const { model, key, options } of GUARD_INDEXES) {
    const collection = mongoose.models[model]?.collection.collectionName;
    if (!collection) continue;
    try {
      await mongoose.connection.db.collection(collection).createIndex(key, options);
    } catch (err) {
      console.error(`[db] could not create index ${options.name} on ${collection}: ${err.message}. Resolve the duplicate records, then restart.`);
    }
  }
}

/** Multi-document transactions need a replica set or a sharded cluster (every MongoDB Atlas cluster is one). */
async function detectTransactionSupport() {
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    return Boolean(hello.setName) || hello.msg === 'isdbgrid';
  } catch {
    return false;
  }
}

export const supportsTransactions = () => transactionsSupported;

/**
 * Runs `fn(session)` inside a MongoDB transaction so its writes commit or roll back together. Pass the
 * session to every query inside `fn`. Transient conflicts are retried by the driver, so `fn` must only
 * write to the database (send notifications after it returns). On a standalone development server,
 * where transactions don't exist, `fn(null)` runs without one.
 */
export async function withTransaction(fn) {
  if (!transactionsSupported) return fn(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(
      async () => {
        result = await fn(session);
      },
      { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
    );
    return result;
  } finally {
    await session.endSession();
  }
}

export async function disconnectDB() {
  await mongoose.disconnect();
}
