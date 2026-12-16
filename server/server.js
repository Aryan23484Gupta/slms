import { assertConfig, config } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';
import { startKeepAlive, stopKeepAlive } from './services/keepAlive.js';
import { City, Country, State } from './models/index.js';
import { seedLocations } from './seeders/seed.js';
import { checkStorage } from './services/storage.js';

async function main() {
  assertConfig();
  await connectDB();
  const india = await Country.findOne({ code: 'IN' }).select('_id').lean();
  let locationsMissing = !india;
  if (india) {
    const states = await State.find({ country: india._id, isActive: true }).select('_id').lean();
    const cityCount = states.length
      ? await City.countDocuments({ state: { $in: states.map((state) => state._id) }, isActive: true })
      : 0;
    locationsMissing = states.length < 36 || cityCount === 0;
  }
  if (locationsMissing) {
    console.log('India location records are missing; syncing the committed location dataset.');
    await seedLocations();
  }
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`SLMS API listening on http://localhost:${config.port} (${config.nodeEnv})`);
  });
  startScheduler();
  startKeepAlive();
  checkStorage(); // logs whether Supabase Storage is reachable; never blocks startup

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down...`);
    stopScheduler();
    stopKeepAlive();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('unhandledRejection', (reason) => console.error('[process] unhandled promise rejection', reason));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
