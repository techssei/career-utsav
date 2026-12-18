'use strict';
// /play: the six stall games. The pages in public/play come from the stall-games app and call
// these routes with relative links (api/...), so they keep the same shape as that app.
//   /play/       games on the phone        /play/tv    scoreboard for the stall TV
//   /play/host   table scores, queue, gifts (needs HOST_PIN)
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const repos = require('../repos');
const v = require('../lib/validate');
const { query } = require('../db/pool');
const { wrap } = require('../lib/http');
const G = require('../games');
const U = require('../games/util');
const { hostScript } = require('../games/engine');
const limit = require('../lib/limit');
const { pool } = require('../db/pool');

const router = express.Router();
const STREAMS = ['Commerce', 'Science', 'Arts', 'Other'];
const PUBLIC = path.join(__dirname, '..', '..', 'public', 'play');
const err = G.httpErr;

// The pages use relative links, so /play must end in a slash.
router.get('/', (req, res, next) => (req.originalUrl.split('?')[0].endsWith('/') ? next() : res.redirect(301, '/play/')));
const page = (file) => (_req, res) => res.sendFile(path.join(PUBLIC, file));
router.get('/', page('index.html'));
router.get('/tv', page('tv.html'));
router.get('/host', page('host.html'));
router.use(express.static(PUBLIC, { index: false, maxAge: config.isProd ? '5m' : 0 }));

const registerLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: config.isTest ? 100000 : 400, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many sign-ups from this network. Wait a few minutes, or ask our team at the stall.' }
});

// ---------- who is asking ----------
const cookieToken = (req) => ((req.headers.cookie || '').match(/(?:^|;\s*)utsav_pass=([\w-]{24})(?:;|$)/) || [])[1];
async function auth(req) {
  // Only the httpOnly cookie signs a player in. On a shared phone it belongs to whoever signed up
  // last, and a results link (/p/<token>, e.g. from the Google Sheet) only shows results: it can't
  // be used to play, or to use up, someone else's games.
  const token = cookieToken(req);
  const p = token && (await repos.players.byToken(token));
  if (!p) throw err(401, 'Please sign in again');
  return p;
}
const passCookie = (res, token) => res.cookie('utsav_pass', token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 7 * 24 * 3600 * 1000 });

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
/** A stable, meaningless id for a leaderboard row (the TV animates rows by it). */
const rowKey = (id) => crypto.createHmac('sha256', config.SESSION_SECRET).update(`row:${id}`).digest('base64url').slice(0, 12);
/** A row id from the request, or 0 (matches nothing) if it isn't a positive int4. */
const dbId = (x) => { const n = Number(x); return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : 0; };
async function hostAuth(req) {
  if (!config.HOST_PIN) throw err(503, 'The host console is off. Set HOST_PIN (8+ characters) on the server.');
  // Failed PINs are counted in the database, so guessing can't be spread over many instances.
  const key = `host-fail:${req.ip}`;
  if (await limit.over(key, 10, 900)) throw err(429, 'Too many wrong PINs. Wait 15 minutes.');
  if (!crypto.timingSafeEqual(digest(req.get('x-host-pin') || ''), digest(config.HOST_PIN))) {
    await limit.hit(key);
    throw err(401, 'Wrong host PIN');
  }
}

// ---------- shared views ----------
async function publicGames() {
  return (await G.games()).map((g) => ({
    id: g.id, name: g.name, tagline: g.tagline, how: g.how, color: g.color, ink: g.ink, story: g.story, emoji: g.emoji, mascot: g.mascot,
    rounds: g.rounds, minutes: g.minutes, online: g.modes.includes('online'), offline: g.modes.includes('offline') && g.tableOpen,
    revealLine: g.revealLine, course: g.course
  }));
}

async function config_() {
  return { event: G.CFG.event, scoring: { perGameMax: 100, rule: 'average' }, games: await publicGames(), streams: STREAMS, maxTotal: 100 };
}

/** Every counted score, by game slug. */
async function bestByGame(playerId) {
  const r = await query(`SELECT g.slug, y.score::float8 AS score FROM plays y JOIN games g ON g.id = y.game_id
    WHERE y.player_id = $1 AND y.voided_at IS NULL AND g.slug IS NOT NULL`, [playerId]);
  return Object.fromEntries(r.rows.map((x) => [x.slug, x.score]));
}

async function rankOf(playerId) {
  const r = await query(`SELECT l.rank, l.points, (SELECT count(*)::int FROM leaderboard) AS "of" FROM leaderboard l WHERE l.player_id = $1`, [playerId]);
  if (r.rows.length) return { rank: r.rows[0].rank, of: r.rows[0].of, total: r.rows[0].points };
  const n = (await query('SELECT count(*)::int AS n FROM leaderboard')).rows[0].n;
  return { rank: null, of: n, total: 0 };
}

const mode = (m) => (m === 'phone' ? 'online' : 'offline');

async function meView(p) {
  const [best, rk, active, queue, results] = await Promise.all([
    bestByGame(p.id), rankOf(p.id), G.activeMatchIds(p.id),
    query('SELECT game_slug FROM table_queue WHERE player_id = $1', [p.id]),
    query(`SELECT y.request_id AS id, g.slug AS game, y.score::float8 AS score, y.mode, y.result, y.created_at FROM plays y
      JOIN games g ON g.id = y.game_id WHERE y.player_id = $1 AND y.voided_at IS NULL AND g.slug IS NOT NULL ORDER BY y.id DESC LIMIT 12`, [p.id])
  ]);
  const plays = Object.fromEntries(Object.keys(best).map((k) => [k, 1]));
  return {
    player: { code: p.code, name: p.name, stream: p.stream, giftClaimed: p.gift_claimed },
    best, plays, total: rk.total, maxTotal: 100, rank: rk.rank, of: rk.of,
    giftUnlocked: Object.keys(best).length >= G.CFG.event.gift.minGames,
    activeMatch: active[0] || null,
    queue: queue.rows.map((q) => q.game_slug),
    results: results.rows.reverse().map((x) => ({ id: x.id, game: x.game, score: x.score, mode: mode(x.mode), result: x.result, ts: new Date(x.created_at).getTime() }))
  };
}

async function board(limit) {
  const r = await query(`SELECT l.rank, l.player_id, p.code, p.name, p.hidden, l.points, l.games FROM leaderboard l
    JOIN players p ON p.id = l.player_id ORDER BY l.rank LIMIT $1`, [limit]);
  // No player codes on public screens: anyone could give a leader's code at a table and use up
  // their game. Rows get an opaque key instead.
  return r.rows.map((x) => ({ id: x.player_id, key: rowKey(x.player_id), rank: x.rank, name: G.displayName(x), total: x.points, played: x.games }));
}

// ---------- player ----------
router.get('/api/config', wrap(async (_req, res) => res.json(await config_())));

router.post('/api/register', registerLimiter, wrap(async (req, res) => {
  if (await limit.count(`signup:${req.ip}`, 400, 600)) throw err(429, 'Too many sign-ups from this network. Wait a few minutes, or ask our team at the stall.');
  const { data, errors } = v.check(v.registration, { name: req.body.name, phone: req.body.mobile, email: req.body.email, role: 'student' });
  if (errors) throw err(400, Object.values(errors)[0]);
  if (!req.body.consent) throw err(400, 'Please tick the box so we can send your results.');
  const stream = STREAMS.includes(req.body.stream) ? req.body.stream : '';
  const before = await repos.players.samePerson(data);
  const p = await repos.players.register(data);
  await query('UPDATE players SET consent = true, stream = CASE WHEN $2 = \'\' THEN stream ELSE $2 END WHERE id = $1', [p.id, stream]);
  passCookie(res, p.token);
  res.json({ token: p.token, existing: !!before, me: await meView({ ...p, stream }) });
}));

router.post('/api/logout', (_req, res) => { res.clearCookie('utsav_pass'); res.json({ ok: true }); });

router.get('/api/me', wrap(async (req, res) => {
  const me = await auth(req);
  await G.maybeSweep(); // finish matches nobody is watching, even when no TV is open
  res.json(await meView(me));
}));

router.get('/api/leaderboard', wrap(async (req, res) => {
  const top = await board(Math.max(1, Math.min(parseInt(req.query.limit, 10) || 10, 30)));
  const tok = cookieToken(req);
  const me = tok ? await repos.players.byToken(tok) : null;
  const of = (await query('SELECT count(*)::int AS n FROM leaderboard')).rows[0].n;
  res.json({ top: top.map(({ id, ...x }) => ({ ...x, you: !!me && me.id === id })), of });
}));

// ---------- matches ----------
router.post('/api/match/create', wrap(async (req, res) => {
  const me = await auth(req);
  const m = await G.createMatch(me.id, String(req.body.game || ''), req.body.mode);
  res.json({ id: m.id, matchCode: m.code });
}));

router.post('/api/match/join', wrap(async (req, res) => {
  const me = await auth(req);
  const key = `join-fail:${req.ip}`;
  if (await limit.over(key, 30, 600)) throw err(429, 'Too many wrong match codes. Wait a few minutes.');
  try {
    const m = await G.joinMatch(me.id, req.body.code);
    res.json({ id: m.id });
  } catch (e) {
    if (e.status === 404) await limit.hit(key);
    throw e;
  }
}));

async function matchRoute(req, res, action) {
  const me = await auth(req);
  const code = String(me.id);
  if (action === 'quit') {
    await G.withMatch(req.params.id, (e, m) => {
      if (!m.players.some((p) => p.code === code)) throw err(403, 'Not in this match');
      e.abandon(m, code);
    });
    return res.json({ ok: true });
  }
  const view = await G.withMatch(req.params.id, (e, m) => {
    if (action === 'answer') e.answer(m, code, Number(req.body.q), req.body.choice);
    else if (action === 'ready') e.ready(m, code);
    else if (action === 'solo') { if (m.players[0].code !== code) throw err(403, 'Not yours'); e.toSolo(m); }
    return e.view(m, code);
  });
  if (view.opp) view.opp.code = undefined; // the opponent's player id is not for phones
  if (view.final) {
    const rk = await rankOf(me.id);
    Object.assign(view.final, { rank: rk.rank, of: rk.of, total: rk.total, best: (await bestByGame(me.id))[view.game] });
  }
  res.json(view);
}
router.get('/api/match/:id([a-f0-9]{12})', wrap((req, res) => matchRoute(req, res, null)));
router.post('/api/match/:id([a-f0-9]{12})/:action(answer|ready|solo|quit)', wrap((req, res) => matchRoute(req, res, req.params.action)));

// ---------- table queue ----------
router.post('/api/queue/join', wrap(async (req, res) => {
  const me = await auth(req);
  const g = (await G.games()).find((x) => x.id === req.body.game);
  if (!g || !g.modes.includes('offline') || !g.tableOpen) throw err(400, 'That table is closed right now.');
  if (await G.hasPlayed(me.id, g.id)) throw err(409, 'You have already played this game. Try another one!');
  await query('INSERT INTO table_queue (player_id, game_slug) VALUES ($1, $2) ON CONFLICT DO NOTHING', [me.id, g.id]);
  res.json({ ok: true });
}));
router.post('/api/queue/leave', wrap(async (req, res) => {
  const me = await auth(req);
  await query('DELETE FROM table_queue WHERE player_id = $1 AND ($2::text IS NULL OR game_slug = $2)', [me.id, req.body.game || null]);
  res.json({ ok: true });
}));

// ---------- TV ----------
async function settings() { return (await query('SELECT * FROM settings')).rows[0]; }
function joinUrl(req, s) {
  if (s.join_url) return s.join_url;
  return `${req.protocol}://${req.get('host')}/`;
}
async function tvState(req) {
  await G.maybeSweep();
  const [list, s, top, counts, recent] = await Promise.all([
    G.games(), settings(), board(12),
    query(`SELECT (SELECT count(*) FROM players WHERE removed_at IS NULL)::int AS players,
      (SELECT count(*) FROM plays WHERE voided_at IS NULL)::int AS plays, (SELECT count(*) FROM leaderboard)::int AS ranked`),
    query(`SELECT y.request_id AS id, y.created_at, p.code, p.name, p.hidden, g.slug, y.score::float8 AS score, y.mode
      FROM plays y JOIN players p ON p.id = y.player_id JOIN games g ON g.id = y.game_id
      WHERE y.voided_at IS NULL AND p.removed_at IS NULL AND NOT p.hidden AND g.slug IS NOT NULL ORDER BY y.id DESC LIMIT 8`)
  ]);
  const best = {};
  if (top.length) {
    const r = await query(`SELECT y.player_id, g.slug, y.score::float8 AS score FROM plays y JOIN games g ON g.id = y.game_id
      WHERE y.voided_at IS NULL AND y.player_id = ANY($1)`, [top.map((t) => t.id)]);
    for (const x of r.rows) (best[x.player_id] = best[x.player_id] || {})[x.slug] = x.score;
  }
  return {
    t: Date.now(), joinUrl: joinUrl(req, s), announcement: s.announcement,
    games: list.map((g) => ({ id: g.id, name: g.name, short: g.short, emoji: g.emoji, color: g.color })),
    maxTotal: 100,
    top: top.map((r) => ({ key: r.key, rank: r.rank, name: r.name, total: r.total, played: r.played, best: best[r.id] || {} })),
    counts: counts.rows[0],
    recent: recent.rows.map((x) => ({ id: x.id, ts: new Date(x.created_at).getTime(), name: G.displayName(x), game: x.slug, score: x.score, mode: mode(x.mode) }))
  };
}
router.get('/api/tv', wrap(async (req, res) => res.json(await tvState(req))));
// The TV page listens on a stream. A serverless host can't hold one open, so this sends the
// current state and closes; the browser reconnects after `retry`, which makes it a poll.
router.get('/api/tv/stream', wrap(async (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  res.send(`retry: 3000\ndata: ${JSON.stringify(await tvState(req))}\n\n`);
}));

// ---------- host console ----------
const host = express.Router();
router.use('/api/host', (req, _res, next) => { hostAuth(req).then(() => next(), next); }, host);

async function playerCard(where, param) {
  const r = await query(`SELECT * FROM players WHERE removed_at IS NULL AND ${where}`, [param]);
  const p = r.rows[0];
  if (!p) return null;
  return { code: p.code, name: p.name, mobile: p.phone, email: p.email, stream: p.stream, hidden: p.hidden, giftClaimed: p.gift_claimed, best: await bestByGame(p.id) };
}
const byCode = (code) => playerCard('code = $1', U.normCode(code));

host.get('/overview', wrap(async (req, res) => {
  const [list, s, queue, recent, per, counts, leaders] = await Promise.all([
    G.games(), settings(),
    query(`SELECT q.id::text AS id, p.code, q.game_slug AS game, q.created_at, p.name FROM table_queue q JOIN players p ON p.id = q.player_id ORDER BY q.id`),
    query(`SELECT y.id::text AS id, y.created_at, p.code, p.name, g.slug, y.mode, y.score::float8 AS score, y.result, y.voided_at IS NOT NULL AS void,
      COALESCE(a.name, CASE WHEN y.mode = 'phone' THEN 'phone' ELSE 'host' END) AS by
      FROM plays y JOIN players p ON p.id = y.player_id JOIN games g ON g.id = y.game_id LEFT JOIN admins a ON a.id = y.recorded_by
      WHERE g.slug IS NOT NULL ORDER BY y.id DESC LIMIT 25`),
    query(`SELECT g.slug, count(y.id)::int AS plays, count(y.id) FILTER (WHERE y.mode = 'table')::int AS offline, COALESCE(round(avg(y.score)), 0)::int AS avg
      FROM games g LEFT JOIN plays y ON y.game_id = g.id AND y.voided_at IS NULL WHERE g.slug IS NOT NULL GROUP BY g.slug`),
    query(`SELECT (SELECT count(*) FROM players WHERE removed_at IS NULL)::int AS players, (SELECT count(*) FROM plays WHERE voided_at IS NULL)::int AS plays`),
    board(5)
  ]);
  const perGame = Object.fromEntries(per.rows.map((x) => [x.slug, { plays: x.plays, offline: x.offline, avg: x.avg }]));
  for (const g of list) perGame[g.id] = perGame[g.id] || { plays: 0, offline: 0, avg: 0 };
  res.json({
    stats: { ...counts.rows[0], perGame },
    games: list.map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, color: g.color, modes: g.modes, offlineOpen: g.tableOpen, helper: g.scoreHelper || null, rounds: g.rounds, minutes: g.minutes })),
    queue: queue.rows.map((q) => ({ id: q.id, code: q.code, game: q.game, ts: new Date(q.created_at).getTime(), name: q.name })),
    recent: recent.rows.map((x) => ({ id: x.id, ts: new Date(x.created_at).getTime(), code: x.code, name: x.name, game: x.slug, mode: mode(x.mode), score: x.score, result: x.result, void: x.void, by: x.by })),
    settings: { announcement: s.announcement, joinUrl: s.join_url, effectiveJoinUrl: joinUrl(req, s) },
    sheets: { enabled: !!config.SHEET_KEY, lastOk: s.sheet_read_at ? new Date(s.sheet_read_at).getTime() : null, lastError: null, pending: 0 },
    leaders: leaders.map(({ id, ...x }) => x)
  });
}));

host.get('/player', wrap(async (req, res) => {
  const p = await byCode(req.query.code);
  if (!p) throw err(404, 'No player with that code');
  res.json(p);
}));

host.get('/players', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const r = await query(`SELECT code FROM players WHERE removed_at IS NULL AND ($1 = '' OR lower(name) LIKE '%' || $1 || '%'
    OR phone LIKE '%' || $1 || '%' OR lower(email) LIKE '%' || $1 || '%' OR code = upper($1)) ORDER BY id DESC LIMIT 40`, [q]);
  res.json(await Promise.all(r.rows.map((x) => byCode(x.code))));
}));

host.post('/register', wrap(async (req, res) => {
  const { data, errors } = v.check(v.registration, { name: req.body.name, phone: req.body.mobile, email: req.body.email, role: 'student' });
  if (errors) throw err(400, 'Name, a valid 10-digit mobile and a valid email are all needed.');
  const before = await repos.players.samePerson(data);
  const p = await repos.players.register(data);
  const stream = STREAMS.includes(req.body.stream) ? req.body.stream : '';
  if (!before) await query("UPDATE players SET consent = true, source = 'Host desk', stream = $2 WHERE id = $1", [p.id, stream]);
  res.json({ player: await byCode(p.code), existing: !!before });
}));

host.post('/score', wrap(async (req, res) => {
  const g = (await G.games()).find((x) => x.id === req.body.game);
  if (!g || !g.modes.includes('offline')) throw err(400, 'That game has no table version.');
  const entries = Array.isArray(req.body.entries) ? req.body.entries.slice(0, 2) : [];
  if (!entries.length) throw err(400, 'Add at least one player code.');
  const rows = [];
  for (const e of entries) {
    const p = (await query('SELECT id, code, name FROM players WHERE code = $1 AND removed_at IS NULL', [U.normCode(e.code)])).rows[0];
    if (!p) throw err(404, `No player with code ${e.code}`);
    const sc = Number(e.score);
    if (!Number.isFinite(sc) || sc < 0 || sc > 100) throw err(400, 'Scores must be between 0 and 100.');
    rows.push({ p, sc: Math.round(sc) });
  }
  if (rows.length === 2 && rows[0].p.id === rows[1].p.id) throw err(400, 'Both codes are the same player.');
  for (const r of rows) {
    if (await G.hasPlayed(r.p.id, g.id)) throw err(409, `${r.p.name} has already played ${g.name} (each game counts once). If that was a mistake, press Remove on the old score first.`);
  }
  // Both players are saved together or not at all, so an error never leaves half a match.
  const ids = [];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [i, r] of rows.entries()) {
      const other = rows[1 - i];
      r.result = rows.length === 1 ? 'solo' : r.sc === other.sc ? 'tie' : r.sc > other.sc ? 'won' : 'lost';
      const ins = await client.query(`INSERT INTO plays (request_id, player_id, game_id, score, points, mode, result, opponent_id)
        VALUES ($1,$2,$3,$4,$4,'table',$5,$6) ON CONFLICT (player_id, game_id) WHERE voided_at IS NULL DO NOTHING RETURNING id`,
      [crypto.randomUUID(), r.p.id, g.dbId, r.sc, r.result, other ? other.p.id : null]);
      if (!ins.rows.length) throw err(409, `${r.p.name} has already played ${g.name}.`);
      await client.query('DELETE FROM table_queue WHERE player_id = $1 AND game_slug = $2', [r.p.id, g.id]);
      ids.push(ins.rows[0].id);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  const saved = [];
  for (const [i, r] of rows.entries()) {
    const rk = await rankOf(r.p.id);
    saved.push({ id: String(ids[i]), code: r.p.code, name: r.p.name, score: r.sc, result: r.result, total: rk.total, rank: rk.rank });
  }
  res.json({ saved });
}));

host.post('/void', wrap(async (req, res) => {
  const r = await query('UPDATE plays SET voided_at = now() WHERE id = $1 AND voided_at IS NULL RETURNING id', [dbId(req.body.id)]);
  if (!r.rows.length) throw err(404, 'Score not found or already removed');
  res.json({ ok: true });
}));

async function setFlag(req, res, col, value) {
  const r = await query(`UPDATE players SET ${col} = $2 WHERE code = $1 AND removed_at IS NULL RETURNING code`, [U.normCode(req.body.code), value]);
  if (!r.rows.length) throw err(404, 'No player with that code');
  res.json(await byCode(r.rows[0].code));
}
host.post('/gift', wrap((req, res) => setFlag(req, res, 'gift_claimed', req.body.claimed !== false)));
host.post('/hide', wrap((req, res) => setFlag(req, res, 'hidden', !!req.body.hidden)));

host.post('/settings', wrap(async (req, res) => {
  const b = req.body;
  if (typeof b.announcement === 'string') await query('UPDATE settings SET announcement = $1', [b.announcement.slice(0, 120)]);
  if (typeof b.joinUrl === 'string') await query('UPDATE settings SET join_url = $1', [/^https?:\/\//.test(b.joinUrl.trim()) ? b.joinUrl.trim() : '']);
  if (b.offline && typeof b.offline === 'object') {
    for (const [slug, open] of Object.entries(b.offline)) await query('UPDATE games SET table_open = $2 WHERE slug = $1', [slug, !!open]);
  }
  res.json({ ok: true });
}));

host.get('/script', wrap(async (req, res) => {
  const list = await G.games();
  if (!list.find((g) => g.id === req.query.game)) throw err(404, 'Unknown game');
  res.json(hostScript(req.query.game, list, G.DATA));
}));

host.post('/queue/remove', wrap(async (req, res) => {
  await query('DELETE FROM table_queue WHERE id = $1', [dbId(req.body.id)]);
  res.json({ ok: true });
}));

host.post('/sheet-sync', (_req, res) => res.json({ ok: true })); // the Sheet reads the site every minute by itself

host.get('/export', wrap(async (req, res) => {
  const list = await G.games();
  let rows;
  if (req.query.type === 'scores') {
    const r = await query(`SELECT y.created_at, p.code, p.name, p.phone, g.name AS game, y.mode, y.score::float8 AS score, y.result,
      o.code AS opponent, y.seconds::float8 AS seconds, y.voided_at IS NOT NULL AS void
      FROM plays y JOIN players p ON p.id = y.player_id JOIN games g ON g.id = y.game_id LEFT JOIN players o ON o.id = y.opponent_id ORDER BY y.id`);
    rows = [['Time (IST)', 'Code', 'Name', 'Mobile', 'Game', 'Where', 'Score', 'Result', 'Opponent', 'Seconds', 'Status'],
      ...r.rows.map((x) => [U.istStamp(x.created_at), x.code, x.name, x.phone, x.game, x.mode === 'phone' ? 'Phone' : 'Table', x.score, x.result, x.opponent || '', x.seconds ?? '', x.void ? 'Removed' : 'Counted'])];
  } else {
    const r = await query(`SELECT p.*, l.rank, l.points FROM players p LEFT JOIN leaderboard l ON l.player_id = p.id WHERE p.removed_at IS NULL ORDER BY l.rank NULLS LAST, p.id`);
    const scores = await query(`SELECT y.player_id, g.slug, y.score::float8 AS score FROM plays y JOIN games g ON g.id = y.game_id WHERE y.voided_at IS NULL`);
    const by = {};
    for (const x of scores.rows) (by[x.player_id] = by[x.player_id] || {})[x.slug] = x.score;
    rows = [['Rank', 'Code', 'Name', 'Mobile', 'Email', 'Stream', 'Average', ...list.map((g) => g.name), 'Games played', 'Gift collected', 'Registered (IST)'],
      ...r.rows.map((p) => [p.rank || '', p.code, p.name, p.phone, p.email, p.stream, p.points ?? '', ...list.map((g) => (by[p.id] || {})[g.id] ?? ''),
        Object.keys(by[p.id] || {}).length, p.gift_claimed ? 'Yes' : '', U.istStamp(p.created_at)])];
  }
  res.set('Content-Type', 'text/csv; charset=utf-8').send(U.toCsv(rows));
}));

// Errors in the shape the game pages read: { error, dup }.
// eslint-disable-next-line no-unused-vars
router.use('/api', (e, req, res, _next) => {
  const status = e.status || 500;
  if (status >= 500) req.log.error({ err: e }, 'play api error');
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side. Try again in a moment.' : e.message, dup: e.dup || undefined });
});

module.exports = router;
