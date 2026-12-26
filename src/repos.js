'use strict';
// Staff logins, the change counter and the career fair feed. Umang's own SQL is in umang.js.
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
     RETURNING id, username, name`, [username, name, passwordHash]),
  /** Switches off every other login and signs it out. The rows stay: old scores point at them. */
  async keepOnly(usernames) {
    const off = await rows("UPDATE admins SET password_hash = 'off' WHERE NOT (username = ANY($1)) AND password_hash <> 'off' RETURNING id", [usernames]);
    if (off.length) await query("DELETE FROM admin_sessions WHERE (sess->>'adminId')::int = ANY($1)", [off.map((a) => a.id)]);
  }
};

// ---- the career fair of 19 December 2026 ----
// Its players and scores stay in the database, and this keeps its Google Sheet connection working.
// Headings match google-sheet/Code.gs. Removed rows stay in, marked, so automations can skip them.
const GAME_COLUMNS = [['brands', 'Score: Brands'], ['crisis', 'Score: Crisis'], ['prices', 'Score: Price Tags'],
  ['wild', 'Score: Too Good'], ['emoji', 'Score: Emojis'], ['rocket', 'Score: Rocket']];
const sheet = {
  async players() {
    const list = await rows(`SELECT p.id, p.token AS "ID", p.code AS "Code", p.name AS "Name", p.phone AS "Phone", p.email AS "Email",
        initcap(p.role) AS "Student or parent", p.stream AS "Stream", CASE WHEN p.consent THEN 'Yes' ELSE '' END AS "Consent",
        p.source AS "Signed up at",
        CASE WHEN p.removed_at IS NOT NULL THEN 'Removed' WHEN count(y.id) > 0 THEN 'Played' ELSE 'Not played yet' END AS "Status",
        count(y.id)::int AS "Games played", l.points AS "Average", l.rank AS "Rank",
        CASE WHEN p.gift_claimed THEN 'Yes' ELSE '' END AS "Gift collected",
        p.created_at AS "Registered", max(y.created_at) AS "Last played",
        COALESCE(json_object_agg(g.slug, y.score::float8) FILTER (WHERE g.slug IS NOT NULL), '{}') AS scores
      FROM players p LEFT JOIN plays y ON y.player_id = p.id AND y.voided_at IS NULL
      LEFT JOIN games g ON g.id = y.game_id
      LEFT JOIN leaderboard l ON l.player_id = p.id
      GROUP BY p.id, l.points, l.rank ORDER BY p.id`);
    return list.map(({ id, scores, ...p }) => {
      for (const [slug, col] of GAME_COLUMNS) p[col] = scores[slug] ?? null;
      return p;
    });
  },
  scores: () => rows(`SELECT y.request_id AS "ID", y.created_at AS "Time", p.code AS "Code", p.name AS "Name", g.name AS "Game",
      CASE y.mode WHEN 'phone' THEN 'Phone' ELSE 'Table' END AS "Where", initcap(y.result) AS "Result", o.code AS "Opponent code",
      y.seconds::float8 AS "Seconds", y.score::float8 AS "Score", g.max_score::float8 AS "Out of", y.points::float8 AS "Points",
      COALESCE(a.name, CASE y.mode WHEN 'phone' THEN 'Phone' ELSE 'Host console' END) AS "Entered by",
      CASE WHEN y.voided_at IS NULL AND p.removed_at IS NULL THEN 'Counted' ELSE 'Removed' END AS "Status"
    FROM plays y JOIN players p ON p.id = y.player_id JOIN games g ON g.id = y.game_id
    LEFT JOIN admins a ON a.id = y.recorded_by LEFT JOIN players o ON o.id = y.opponent_id
    ORDER BY y.id`),
  markRead: () => rows('UPDATE settings SET sheet_read_at = now()')
};

module.exports = { currentRev, admins, sheet };
