'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const content = require('../content');
const repos = require('../repos');
const v = require('../lib/validate');
const { wrap, publicName, revParam } = require('../lib/http');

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
  res.cookie('utsav_pass', player.token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 7 * 24 * 3600 * 1000 });
  res.status(201).json({ url: `/p/${player.token}` });
}));

async function board(meId) {
  const [top, total] = await Promise.all([repos.leaderboard.top(10), repos.leaderboard.size()]);
  return { total, leaders: top.map((r) => ({ id: r.player_id, rank: r.rank, name: publicName(r.name), points: r.points, you: r.player_id === meId })) };
}

async function passState(player, rev) {
  const [games, plays, mine, standings] = await Promise.all([
    repos.games.active(), repos.plays.forPlayer(player.id), repos.leaderboard.forPlayer(player.id), board(player.id)
  ]);
  return {
    rev,
    // The code is the surprise inside the present, so it isn't sent until a game is chosen.
    // With no games set up there is nothing to choose, so nobody gets stuck without one.
    code: player.selected_game_id || plays.length || !games.length ? player.code : null,
    selectedGameId: player.selected_game_id, games, plays, rank: mine ? mine.rank : null, ...standings,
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

router.post('/api/pass/:token/game', wrap(async (req, res) => {
  const { data: gameId } = v.check(v.id, req.body.gameId);
  const player = await repos.players.byToken(req.params.token);
  if (!player || !gameId || !(await repos.players.selectGame(player.id, gameId))) {
    return res.status(409).json({ error: 'That game is not available right now. Pick another one.' });
  }
  const rev = await repos.currentRev();
  res.json(await passState(await repos.players.byToken(player.token), rev));
}));

router.get('/leaderboard', (_req, res) => res.render('leaderboard.njk'));
router.get('/api/leaderboard', wrap(async (req, res) => {
  const rev = await repos.currentRev();
  if (rev === revParam(req)) return res.status(204).end();
  res.json({ rev, ...(await board()) });
}));

module.exports = router;
