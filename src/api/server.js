import { loadConfig, loadDotEnv } from '../config.js';
import { createRuntime } from '../core/runtime.js';
import { createApp } from './app.js';

const REQUEST_TIMEOUT_MS = 180_000;

async function main() {
  loadDotEnv();
  const config = loadConfig();
  const { db, service, warmUp } = createRuntime(config);
  await warmUp();

  const { app, stop } = createApp({ service, db, config });
  const server = app.listen(config.PORT, () => {
    console.log(`Secure Knowledge Assistant API listening on port ${config.PORT}`);
  });
  server.requestTimeout = REQUEST_TIMEOUT_MS;

  const shutdown = () => {
    stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error(`Unhandled rejection: ${reason instanceof Error ? reason.name : 'unknown'}`);
});

main().catch((error) => {
  console.error(`API failed to start: ${error.message}`);
  process.exitCode = 1;
});
