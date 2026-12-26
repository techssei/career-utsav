'use strict';
// Umang sign-ups and settings: all their SQL, and the rule for when codes are shown.
const crypto = require('crypto');
const { query } = require('./db/pool');

const rows = async (sql, params) => (await query(sql, params)).rows;
const one = async (sql, params) => (await rows(sql, params))[0] || null;

const settings = {
  // `open` is worked out by the database clock, so every copy of the site agrees.
  get: () => one(`SELECT ask_plan AS "askPlan", show_contest AS "showContest", phase, opens_at AS "opensAt",
    (phase = 'open' OR (phase = 'auto' AND now() >= opens_at)) AS open FROM settings`),
  // The second statement tells the other admin screens that something changed.
  async save(s) {
    await query('UPDATE settings SET ask_plan = $1, phase = $2, opens_at = $3, show_contest = $4', [s.askPlan, s.phase, s.opensAt, s.showContest]);
    await query('UPDATE app_state SET rev = rev + 1');
  }
};

// Four digits: easy to say over a noisy stall. Five only once all 9000 are used.
const FREE_CODE = `SELECT n::text AS code FROM generate_series($1::int, $2::int) n
  WHERE NOT EXISTS (SELECT 1 FROM signups WHERE code = n::text) ORDER BY random() LIMIT 1`;

const signups = {
  byToken: (token) => one('SELECT * FROM signups WHERE token = $1 AND removed_at IS NULL', [token]),
  byId: (id) => one(`SELECT s.*, a.name AS confirmed_name FROM signups s LEFT JOIN admins a ON a.id = s.confirmed_by
    WHERE s.id = $1 AND s.removed_at IS NULL`, [id]),

  /** The new sign-up, or the one this phone number already has. Null if that one has another email. */
  async register(p) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const existing = await one('SELECT * FROM signups WHERE phone = $1 AND removed_at IS NULL', [p.phone]);
      if (existing) return existing.email === p.email ? existing : null;
      const free = (await one(FREE_CODE, [1000, 9999])) || (await one(FREE_CODE, [10000, 99999]));
      const created = await one(`INSERT INTO signups (token, code, name, phone, email, plan)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *`,
      [crypto.randomBytes(18).toString('base64url'), free.code, p.name, p.phone, p.email, p.plan || null]);
      if (created) return created;
    }
    throw new Error('could not allocate a code');
  },

  /** Ticks or unticks one Instagram page. Fixed once they have joined. */
  follow: (id, account, done) => query(`UPDATE signups SET followed = CASE WHEN $3 THEN array_append(array_remove(followed, $2), $2) ELSE array_remove(followed, $2) END
    WHERE id = $1 AND joined_at IS NULL`, [id, account, done]),
  /** Only once every account in `needed` has been ticked. */
  join: (id, needed) => query('UPDATE signups SET joined_at = now() WHERE id = $1 AND joined_at IS NULL AND followed @> $2::text[]', [id, needed]),

  /** A code works once: null if it was already used, not finished, or removed. */
  confirm: (id, adminId) => one(`UPDATE signups SET confirmed_at = now(), confirmed_by = $2
    WHERE id = $1 AND confirmed_at IS NULL AND joined_at IS NOT NULL AND removed_at IS NULL RETURNING id`, [id, adminId]),
  unconfirm: (id) => query('UPDATE signups SET confirmed_at = NULL, confirmed_by = NULL WHERE id = $1 AND confirmed_at IS NOT NULL', [id]),
  /** Not someone who has a band: they could sign up again and get a second one. */
  remove: (id) => one('UPDATE signups SET removed_at = now() WHERE id = $1 AND removed_at IS NULL AND confirmed_at IS NULL RETURNING id', [id]),

  changedSince: (rev) => rows(`SELECT s.id, s.code, s.name, s.phone, s.email, s.plan, cardinality(s.followed) AS followed,
      s.created_at AS "createdAt", s.joined_at AS "joinedAt", s.confirmed_at AS "confirmedAt", a.name AS "confirmedBy",
      s.removed_at IS NOT NULL AS removed
    FROM signups s LEFT JOIN admins a ON a.id = s.confirmed_by WHERE s.rev > $1 ORDER BY s.id`, [rev]),
  all: () => rows(`SELECT s.*, a.name AS confirmed_name FROM signups s LEFT JOIN admins a ON a.id = s.confirmed_by
    WHERE s.removed_at IS NULL ORDER BY s.id`)
};

module.exports = { settings, signups };
