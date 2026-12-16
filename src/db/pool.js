'use strict';
const { Pool } = require('pg');
const config = require('../config');
const log = require('../lib/log');

const pool = new Pool({
  connectionString: config.DATABASE_URL,
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
  max: config.PG_POOL_MAX,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: config.PG_CONNECT_TIMEOUT_MS,
  statement_timeout: 15000
});
pool.on('error', (err) => log.error({ err }, 'idle pg client error'));

const query = (text, params) => pool.query(text, params);
module.exports = { pool, query };
