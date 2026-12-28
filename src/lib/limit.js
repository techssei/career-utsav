'use strict';
// Attempt limits kept in Postgres, so they hold across every serverless instance.
const { query } = require('../db/pool');
const config = require('../config');

// Off in tests unless a test switches it on to check the limits themselves.
const off = () => config.isTest && !module.exports.inTests;

/** True when `key` already has `max` or more hits in the last `seconds`. Does not add a hit. */
async function over(key, max, seconds) {
  if (off()) return false;
  const r = await query('SELECT count(*)::int AS n FROM rate_hits WHERE key = $1 AND at > now() - make_interval(secs => $2)', [key, seconds]);
  return r.rows[0].n >= max;
}

const prune = () => query("DELETE FROM rate_hits WHERE at < now() - interval '1 day'");

/** Records one hit for `key`. Now and then also clears hits too old to matter, so the table stays small. */
async function hit(key) {
  if (off()) return;
  await query('INSERT INTO rate_hits (key) VALUES ($1)', [key]);
  if (Math.random() < 0.01) await prune().catch(() => {});
}

/** Records a hit, then reports whether `key` is now past `max` in the last `seconds`. */
async function count(key, max, seconds) {
  if (off()) return false;
  await hit(key);
  return over(key, max + 1, seconds);
}

module.exports = { over, hit, count, prune, inTests: false };
