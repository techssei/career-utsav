'use strict';
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const content = require('../content');
const repos = require('../repos');
const { settings, signups } = require('../umang');
const v = require('../lib/validate');
const { wrap } = require('../lib/http');

const router = express.Router();
const ACCOUNTS = content.follow.map((f) => f.id);

// Generous on purpose: everyone on the venue Wi-Fi can share one IP address.
const registerLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: config.isTest ? 100000 : 3000, skipFailedRequests: true, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many sign-ups from this network. Wait a few minutes, or ask our team at the stall.' }
});

const savedToken = (req) => ((req.headers.cookie || '').match(/(?:^|;\s*)umang_pass=([\w-]{24})(?:;|$)/) || [])[1];

router.get('/', wrap(async (req, res) => {
  // Scanning the QR code again goes straight back to their own page. /?new=1 is for a friend on the same phone.
  const token = savedToken(req);
  if (token && !req.query.new && (await signups.byToken(token))) return res.redirect(`/p/${token}`);
  const s = await settings.get();
  res.render('home.njk', { opensAt: opensAt(s), phase: s.open ? 'open' : 'waitlist', askPlan: s.askPlan, showContest: s.showContest });
}));

router.post('/api/register', registerLimiter, wrap(async (req, res) => {
  const { data, errors } = v.check(v.signup, req.body);
  if (errors) return res.status(422).json({ errors });
  const person = await signups.register(data);
  if (!person) return res.status(422).json({ errors: { phone: 'This number has already signed up with a different email. Use that email, or ask our team at the stall.' } });
  res.cookie('umang_pass', person.token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 30 * 24 * 3600 * 1000 });
  res.status(201).json({ url: `/p/${person.token}` });
}));

/** For the countdown: only when codes really will open by themselves. */
const opensAt = (s) => (s.phase === 'auto' && !s.open ? s.opensAt.toISOString() : null);

/** What the visitor's phone may know. The code is left out until they have finished the steps
 *  AND codes are open, so it can't be found early by looking at the page source. */
function passState(person, s) {
  const step = !person.joined_at ? 'follow' : person.confirmed_at ? 'confirmed' : s.open ? 'code' : 'waitlist';
  return { step, open: s.open, followed: person.followed, contest: s.showContest, opensAt: opensAt(s), code: step === 'code' || step === 'confirmed' ? person.code : null };
}

router.get('/p/:token', wrap(async (req, res, next) => {
  const [person, s] = await Promise.all([signups.byToken(req.params.token), settings.get()]);
  if (!person) return next();
  res.render('pass.njk', { person, showContest: s.showContest, state: JSON.stringify(passState(person, s)) });
}));

const withPerson = (fn) => wrap(async (req, res) => {
  let person = await signups.byToken(req.params.token);
  if (!person) return res.status(404).json({ error: 'This sign-up is no longer active. Ask our team at the SSEI stall.' });
  if (fn) {
    if ((await fn(person, req, res)) === false) return;
    person = await signups.byToken(req.params.token);
  }
  res.json(passState(person, await settings.get()));
});

router.get('/api/pass/:token', withPerson());
router.post('/api/pass/:token/follow', withPerson(async (person, req, res) => {
  if (!ACCOUNTS.includes(req.body.account)) { res.status(422).json({ error: 'Reload the page and try again.' }); return false; }
  await signups.follow(person.id, req.body.account, req.body.done !== false);
}));
router.post('/api/pass/:token/join', withPerson((person) => signups.join(person.id, ACCOUNTS)));

// The career fair's Google Sheet still reads this. Umang sign-ups are not in it.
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
