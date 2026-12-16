'use strict';
// A private PostgreSQL for `npm run dev` and `npm test`. Nothing to install. It lives in the home
// folder, not the project: its constant writes look like project edits to file watchers.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Client } = require('pg');

async function answers(url) {
  const c = new Client({ connectionString: url, connectionTimeoutMillis: 1500 });
  c.on('error', () => {});
  try { await c.connect(); await c.end(); return true; } catch { return false; }
}

module.exports = async function startPg(name, port) {
  const url = `postgres://utsav:utsav@127.0.0.1:${port}/career_utsav`;
  // Still up from a copy that was closed abruptly: use it rather than fail to start a second one.
  if (await answers(url)) return { pg: null, url };
  const dir = path.join(os.homedir(), '.career-utsav-dev', name);
  const EmbeddedPostgres = (await import('embedded-postgres')).default;
  const pg = new EmbeddedPostgres({
    databaseDir: dir, user: 'utsav', password: 'utsav', port, persistent: true, onLog: () => {},
    initdbFlags: ['--locale=C', '--lc-messages=C', '--encoding=UTF8']
  });
  const fresh = !fs.existsSync(path.join(dir, 'PG_VERSION'));
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase('career_utsav');
  return { pg, url };
};
