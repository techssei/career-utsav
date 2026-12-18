'use strict';
// Staff area. Every change is a request carrying the X-Utsav-Admin header: another site can't
// add a custom header to a cross-site request, so that (with a SameSite cookie) blocks CSRF.
const express = require('express');
const session = require('express-session');
const PgStore = require('connect-pg-simple')(session);
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const config = require('../config');
const repos = require('../repos');
const v = require('../lib/validate');
const { pool } = require('../db/pool');
const { wrap, revParam } = require('../lib/http');
const limit = require('../lib/limit');

const router = express.Router();

router.use(session({
  name: 'utsav_admin',
  store: new PgStore({ pool, tableName: 'admin_sessions', createTableIfMissing: false, pruneSessionInterval: config.isTest ? false : 900 }),
  secret: config.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  // Covers a full event day without signing in again.
  cookie: { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 14 * 60 * 60 * 1000, path: '/admin' }
}));
router.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.get('X-Utsav-Admin') === '1') return next();
  res.status(403).json({ error: 'Reload the page and try again.' });
});
router.use(wrap(async (req, _res, next) => {
  if (req.session.adminId) req.admin = await repos.admins.get(req.session.adminId);
  next();
}));

// Keyed by username as well as IP, so one person's typos don't lock out everyone on shared Wi-Fi.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: config.isTest ? 1000 : 10, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${String(req.body.username || '').trim().toLowerCase().slice(0, 60)}`,
  message: { error: 'Too many attempts. Wait 15 minutes and try again.' }
});
// Compared when the username is unknown, so response time doesn't reveal who has an account.
// Precomputed (bcrypt of a throwaway string, cost 12) so cold starts don't spend time hashing.
const DUMMY_HASH = '$2a$12$a2Pna0dS3OMthFYZcdZgHOfkfGQ3DjYpKqnHfYnq/7u2rJNgIJ1Ee';

router.get('/login', (req, res) => (req.admin ? res.redirect('/admin') : res.render('login.njk')));
router.post('/api/login', loginLimiter, wrap(async (req, res) => {
  const name = String(req.body.username || '').trim().toLowerCase().slice(0, 60);
  const keys = [`admin-fail:${req.ip}|${name}`, `admin-fail:${req.ip}`];
  if ((await limit.over(keys[0], 10, 900)) || (await limit.over(keys[1], 50, 900))) {
    return res.status(429).json({ error: 'Too many attempts. Wait 15 minutes and try again.' });
  }
  const user = await repos.admins.byUsername(name);
  const ok = await bcrypt.compare(String(req.body.password || ''), user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    await Promise.all(keys.map(limit.hit));
    return res.status(401).json({ error: 'That username and password don\'t match.' });
  }
  await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
  req.session.adminId = user.id;
  res.json({ ok: true });
}));
router.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

router.use((req, res, next) => {
  if (req.admin) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Sign in again to continue.' });
  res.redirect('/admin/login');
});

router.get('/', (req, res) => res.render('admin.njk', { admin: req.admin }));

// The live feed. Send the last revision seen; get back only what changed since, or 204.
router.get('/api/changes', wrap(async (req, res) => {
  const since = revParam(req);
  const rev = await repos.currentRev();
  if (rev === since) return res.status(204).end();
  const [players, games] = await Promise.all([repos.players.changedSince(since), repos.games.all()]);
  res.json({ rev, players, games });
}));

router.post('/api/plays', wrap(async (req, res) => {
  const { data, errors } = v.check(v.play, req.body);
  if (errors) return res.status(422).json({ error: Object.values(errors)[0] });
  try {
    if (await repos.plays.record({ ...data, adminId: req.admin.id })) return res.status(201).json({ ok: true });
  } catch (e) {
    if (e.code !== '23505') throw e;
    return res.status(409).json({ error: 'This player already has a score for this game, and each game counts once. Remove the old score first.' });
  }
  // Not inserted: either a retry of a save that did go through, or the score was refused.
  const before = await repos.plays.byRequest(data.requestId);
  if (!before) return res.status(409).json({ error: 'Not saved. The score is above this game\'s maximum, or the player was removed.' });
  if (before.player_id === data.playerId && before.game_id === data.gameId && before.score === data.score) return res.json({ ok: true });
  res.status(409).json({ error: 'A different score was already saved for this entry. Check the list, then enter it again.' });
}));
router.delete('/api/plays/:id(\\d{1,9})', wrap(async (req, res) => {
  await repos.plays.void(Number(req.params.id), req.admin.id);
  res.json({ ok: true });
}));
router.delete('/api/players/:id(\\d{1,9})', wrap(async (req, res) => {
  await repos.players.remove(Number(req.params.id));
  req.log.info({ adminId: req.admin.id, playerId: Number(req.params.id) }, 'player removed');
  res.json({ ok: true });
}));

const saveGame = wrap(async (req, res) => {
  const { data, errors } = v.check(v.game, req.body);
  if (errors) return res.status(422).json({ error: Object.values(errors)[0] });
  const game = req.params.id ? await repos.games.update(Number(req.params.id), data) : await repos.games.create(data);
  if (!game) return res.status(409).json({ error: 'Scores are already saved for this game, so its highest score can\'t change.' });
  res.json({ ok: true });
});
router.post('/api/games', saveGame);
router.put('/api/games/:id(\\d{1,9})', saveGame);

// A leading quote stops Excel running a name like "=1+1" as a formula.
function csvCell(x) {
  let s = x == null ? '' : x instanceof Date ? x.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : String(x);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
router.get('/export.csv', wrap(async (_req, res) => {
  const head = ['Rank', 'Average', 'Code', 'Name', 'Phone', 'Email', 'Student or parent', 'Games played', 'Registered'];
  const lines = (await repos.exportRows()).map((r) => [r.rank, r.points, r.code, r.name, r.phone, r.email, r.role, r.games, r.created_at]);
  res.attachment(`career-utsav-${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}.csv`);
  res.type('text/csv').send(`﻿${[head, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n')}`);
}));

module.exports = router;
