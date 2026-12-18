'use strict';
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const content = require('../content');
const repos = require('../repos');
const v = require('../lib/validate');
const { wrap, publicName, revParam } = require('../lib/http');
const { query } = require('../db/pool');

const router = express.Router();

// Generous on purpose: everyone on the venue Wi-Fi can share one IP address.
const registerLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: config.isTest ? 100000 : 400, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many sign-ups from this network. Wait a few minutes, or ask our team at the stall.' }
});

const savedToken = (req) => ((req.headers.cookie || '').match(/(?:^|;\s*)utsav_pass=([\w-]{24})(?:;|$)/) || [])[1];

router.get('/', wrap(async (req, res) => {
  const token = savedToken(req);
  res.render('home.njk', { saved: token ? await repos.players.byToken(token) : null });
}));

router.post('/api/register', registerLimiter, wrap(async (req, res) => {
  const { data, errors } = v.check(v.registration, req.body);
  if (errors) return res.status(422).json({ errors });
  const player = await repos.players.register(data);
  await query('UPDATE players SET consent = true WHERE id = $1 AND NOT consent', [player.id]); // the form says so under the button
  res.cookie('utsav_pass', player.token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 7 * 24 * 3600 * 1000 });
  res.status(201).json({ url: `/p/${player.token}` });
}));

async function board(meId) {
  const [top, total] = await Promise.all([repos.leaderboard.top(10), repos.leaderboard.size()]);
  return { total, leaders: top.map((r) => ({ id: r.player_id, rank: r.rank, name: publicName(r.name), points: r.points, you: r.player_id === meId })) };
}

async function passState(player, rev) {
  const [plays, mine, standings] = await Promise.all([repos.plays.forPlayer(player.id), repos.leaderboard.forPlayer(player.id), board(player.id)]);
  return {
    rev, code: player.code, plays, rank: mine ? mine.rank : null, average: mine ? mine.points : null, ...standings,
    // Which courses the games relate to stays a surprise until they have played.
    courses: plays.length ? content.courses : null
  };
}

router.get('/p/:token', wrap(async (req, res, next) => {
  const rev = await repos.currentRev();
  const player = await repos.players.byToken(req.params.token);
  if (!player) return next();
  res.render('pass.njk', { player, state: JSON.stringify(await passState(player, rev)) });
}));

router.get('/api/pass/:token', wrap(async (req, res) => {
  const rev = await repos.currentRev();
  if (rev === revParam(req)) return res.status(204).end();
  const player = await repos.players.byToken(req.params.token);
  if (!player) return res.status(404).json({ error: 'This play code is no longer active. Ask our team at the stall.' });
  res.json(await passState(player, rev));
}));

router.get('/leaderboard', (_req, res) => res.render('leaderboard.njk'));
router.get('/api/leaderboard', wrap(async (req, res) => {
  const rev = await repos.currentRev();
  if (rev === revParam(req)) return res.status(204).end();
  res.json({ rev, ...(await board()) });
}));

// Read by the Google Sheet once a minute. It asks us, so a Google outage can't hold up a sign-up.
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
router.get('/api/sheet', wrap(async (req, res) => {
  const key = (req.get('authorization') || '').replace(/^Bearer /, '');
  if (!config.SHEET_KEY || !crypto.timingSafeEqual(digest(key), digest(config.SHEET_KEY))) {
    return res.status(401).json({ error: 'Wrong or missing sheet key.' });
  }
  const [players, scores] = await Promise.all([repos.sheet.players(), repos.sheet.scores(), repos.sheet.markRead()]);
  res.json({ players, scores });
}));

module.exports = router;
