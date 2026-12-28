'use strict';
// `npm test`: runs the tests against a throwaway local database.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

(async () => {
  const { pg, url } = await require('./local-pg')('pg-test', 5435);
  const files = fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => path.join('test', f));
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], {
    cwd: ROOT, stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: url, DATABASE_SSL: 'false', SESSION_SECRET: 'test-only-'.repeat(5), SHEET_KEY: 'sheet-key-'.repeat(4), GUPSHUP_API_KEY: 'test', GUPSHUP_APP_NAME: 'TestApp', GUPSHUP_SOURCE: '+91 90000 00000', GUPSHUP_OTP_TEMPLATE_ID: 'template-1', LOG_LEVEL: 'silent' }
  });
  if (pg) await pg.stop();
  process.exit(r.status ?? 1);
})().catch((err) => { console.error(err); process.exit(1); });
