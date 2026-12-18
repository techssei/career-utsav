'use strict';
// Attempt limits kept in Postgres, so they hold across every serverless instance.
const { query } = require('../db/pool');
const config = require('../config');

/** True when `key` already has `max` or more hits in the last `seconds`. Does not add a hit. */
async function over(key, max, seconds) {
  if (config.isTest) return false;
  const r = await query('SELECT count(*)::int AS n FROM rate_hits WHERE key = $1 AND at > now() - make_interval(secs => $2)', [key, seconds]);
  return r.rows[0].n >= max;
}

/** Records one hit for `key`. */
const hit = (key) => query('INSERT INTO rate_hits (key) VALUES ($1)', [key]);

/** Records a hit, then reports whether `key` is now past `max` in the last `seconds`. */
async function count(key, max, seconds) {
  if (config.isTest) return false;
  await hit(key);
  return over(key, max + 1, seconds);
}

const prune = () => query("DELETE FROM rate_hits WHERE at < now() - interval '1 day'");

module.exports = { over, hit, count, prune };
