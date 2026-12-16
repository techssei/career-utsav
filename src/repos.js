'use strict';
// All SQL lives here.
const crypto = require('crypto');
const { query } = require('./db/pool');

const rows = async (sql, params) => (await query(sql, params)).rows;
const one = async (sql, params) => (await rows(sql, params))[0] || null;

// Read this BEFORE the data it describes: then a change in between is sent twice, never missed.
const currentRev = async () => Number((await one('SELECT rev FROM app_state')).rev);

const admins = {
  get: (id) => one('SELECT id, username, name FROM admins WHERE id = $1', [id]),
  byUsername: (u) => one('SELECT * FROM admins WHERE username = lower($1)', [u]),
  upsert: ({ username, name, passwordHash }) => one(
    `INSERT INTO admins (username, name, password_hash) VALUES (lower($1), $2, $3)
     ON CONFLICT (username) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash
     RETURNING id, username, name`, [username, name, passwordHash])
};

const games = {
  all: () => rows(`SELECT id, name, description, after_text AS "afterText", max_score::float8 AS "maxScore", position, active
    FROM games ORDER BY position, id`),
  active: () => rows('SELECT id, name, description FROM games WHERE active ORDER BY position, id'),
  create: (g) => one(`INSERT INTO games (name, description, after_text, max_score, position, active)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [g.name, g.description, g.afterText, g.maxScore, g.position, g.active]),
  // The maximum can't change once scores exist: the points already given were worked out from it.
  update: (id, g) => one(`UPDATE games SET name=$2, description=$3, after_text=$4, max_score=$5, position=$6, active=$7
    WHERE id=$1 AND (max_score = $5 OR NOT EXISTS (SELECT 1 FROM plays WHERE game_id = $1 AND voided_at IS NULL))
    RETURNING id`, [id, g.name, g.description, g.afterText, g.maxScore, g.position, g.active])
};

// Codes are four digits: easy to say over a noisy stall and to type on a number pad.
// Five digits only if all 9000 are used.
const FREE_CODE = `SELECT n::text AS code FROM generate_series($1::int, $2::int) n
  WHERE NOT EXISTS (SELECT 1 FROM players WHERE code = n::text) ORDER BY random() LIMIT 1`;

const players = {
  byToken: (token) => one('SELECT * FROM players WHERE token = $1 AND removed_at IS NULL', [token]),
  samePerson: (p) => one(`SELECT * FROM players WHERE phone = $1 AND lower(email) = lower($2)
    AND lower(name) = lower($3) AND removed_at IS NULL`, [p.phone, p.email, p.name]),

  async register(p) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const existing = await players.samePerson(p);
      if (existing) return existing;
      const free = (await one(FREE_CODE, [1000, 9999])) || (await one(FREE_CODE, [10000, 99999]));
      const created = await one(`INSERT INTO players (token, code, name, phone, email, role)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *`,
      [crypto.randomBytes(18).toString('base64url'), free.code, p.name, p.phone, p.email, p.role]);
      if (created) return created;
    }
    throw new Error('could not allocate a play code');
  },

  selectGame: (id, gameId) => one(`UPDATE players SET selected_game_id = $2
    WHERE id = $1 AND EXISTS (SELECT 1 FROM games WHERE id = $2 AND active) RETURNING id`, [id, gameId]),
  remove: (id) => one('UPDATE players SET removed_at = now() WHERE id = $1 AND removed_at IS NULL RETURNING id', [id]),

  changedSince: (rev) => rows(`SELECT p.id, p.code, p.name, p.phone, p.email, p.role,
      p.selected_game_id AS "selectedGameId", p.created_at AS "createdAt", p.removed_at IS NOT NULL AS removed,
      COALESCE((SELECT json_agg(json_build_object('id', y.id, 'gameId', y.game_id, 'score', y.score::float8,
        'points', y.points::float8, 'at', y.created_at, 'by', a.name) ORDER BY y.id)
        FROM plays y JOIN admins a ON a.id = y.recorded_by WHERE y.player_id = p.id AND y.voided_at IS NULL), '[]') AS plays
    FROM players p WHERE p.rev > $1 ORDER BY p.id`, [rev])
};

const plays = {
  forPlayer: (playerId) => rows(`SELECT g.name AS game, g.after_text AS "afterText", y.points::float8 AS points
    FROM plays y JOIN games g ON g.id = y.game_id WHERE y.player_id = $1 AND y.voided_at IS NULL ORDER BY y.id DESC`, [playerId]),
  byRequest: (requestId) => one('SELECT player_id, game_id, score::float8 AS score FROM plays WHERE request_id = $1', [requestId]),
  record: (p) => one(`INSERT INTO plays (request_id, player_id, game_id, score, points, recorded_by)
    SELECT $1, pl.id, g.id, $4::numeric, round($4::numeric / g.max_score * 100, 1), $5
    FROM players pl, games g
    WHERE pl.id = $2 AND pl.removed_at IS NULL AND g.id = $3 AND $4::numeric <= g.max_score
    ON CONFLICT (request_id) DO NOTHING RETURNING id`, [p.requestId, p.playerId, p.gameId, p.score, p.adminId]),
  void: (id, adminId) => one('UPDATE plays SET voided_at = now(), voided_by = $2 WHERE id = $1 AND voided_at IS NULL RETURNING id', [id, adminId])
};

const leaderboard = {
  top: (n) => rows('SELECT * FROM leaderboard ORDER BY rank LIMIT $1', [n]),
  forPlayer: (id) => one('SELECT rank FROM leaderboard WHERE player_id = $1', [id]),
  size: async () => (await one('SELECT count(*)::int AS n FROM leaderboard')).n
};

const exportRows = () => rows(`SELECT p.code, p.name, p.phone, p.email, p.role, p.created_at, l.rank, l.points,
    (SELECT string_agg(g.name || ': ' || y.score::float8 || '/' || g.max_score::float8, '; ' ORDER BY y.id)
     FROM plays y JOIN games g ON g.id = y.game_id WHERE y.player_id = p.id AND y.voided_at IS NULL) AS games
  FROM players p LEFT JOIN leaderboard l ON l.player_id = p.id
  WHERE p.removed_at IS NULL ORDER BY l.rank NULLS LAST, p.id`);

module.exports = { currentRev, admins, games, players, plays, leaderboard, exportRows };
