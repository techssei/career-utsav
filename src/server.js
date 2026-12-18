'use strict';
const config = require('./config');
const log = require('./lib/log');
const { createApp } = require('./app');
const { pool } = require('./db/pool');
const { migrate } = require('./db/migrate');

async function main() {
  await migrate({ quiet: true });
  await require('./games').seed();
  const server = createApp().listen(config.PORT, () => log.info({ port: config.PORT }, 'listening'));
  const shutdown = () => {
    server.close(async () => { await pool.end(); process.exit(0); });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
main().catch((err) => { log.fatal({ err }, 'failed to start'); process.exit(1); });
