'use strict';
// Minimal forward-only migration runner. Each file in migrations/ runs once, in name order,
// and is recorded in schema_migrations. All pending files run in one transaction under a
// transaction-scoped lock: two cold starts can't race, and the lock can't outlive its
// transaction even behind a connection pooler.
const fs = require('fs');
const path = require('path');
const { pool } = require('./pool');

const DIR = path.join(__dirname, 'migrations');

async function migrate({ quiet = false } = {}) {
  const client = await pool.connect();
  let file = null;
  try {
    await client.query('BEGIN');
    // Serialise concurrent cold starts: only one runner at a time. Released at COMMIT/ROLLBACK.
    await client.query('SELECT pg_advisory_xact_lock(727002)');
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const applied = [];
    for (file of fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(file)) continue;
      await client.query(fs.readFileSync(path.join(DIR, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
      applied.push(file);
    }
    await client.query('COMMIT');
    if (!quiet) for (const f of applied) console.log(`applied ${f}`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw new Error(file ? `migration ${file} failed: ${err.message}` : err.message);
  } finally {
    client.release();
  }
}

module.exports = { migrate };

if (require.main === module) {
  migrate()
    .then(() => pool.end())
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
