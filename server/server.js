import { assertConfig, config } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { startScheduler, stopScheduler } from './services/scheduler.js';

async function main() {
  assertConfig();
  await connectDB();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`SLMS API listening on http://localhost:${config.port} (${config.nodeEnv})`);
  });
  startScheduler();

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down...`);
    stopScheduler();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
