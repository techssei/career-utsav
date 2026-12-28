'use strict';
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const content = require('../content');
const repos = require('../repos');
const { settings, signups } = require('../umang');
const otp = require('../otp');
const v = require('../lib/validate');
const { wrap } = require('../lib/http');
const limit = require('../lib/limit');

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
  res.render('umang-home.njk', { askPlan: s.askPlan, showContest: s.showContest, askOtp: s.askOtp && otp.configured });
}));

router.post('/api/register', registerLimiter, wrap(async (req, res) => {
  // The same allowance, counted in the database: the limiter above only sees one serverless copy's memory.
  if (await limit.count(`signup:${req.ip}`, 3000, 600)) {
    return res.status(429).json({ error: 'Too many sign-ups from this network. Wait a few minutes, or ask our team at the stall.' });
  }
  const { data, errors } = v.check(v.signup, req.body);
  if (errors) return res.status(422).json({ errors });
  const verified = otp.checkToken(data.phone, req.body.otpToken);
  if (!verified && otp.configured && (await settings.get()).askOtp) {
    return res.status(422).json({ errors: { phone: 'Confirm this number with an OTP first. If you don\'t see Get OTP, reload the page.' }, needOtp: true });
  }
  const person = await signups.register(data);
  if (!person) return res.status(422).json({ errors: { phone: 'This number has already signed up with a different email. Use that email, or ask our team at the stall.' } });
  if (verified) await signups.verified(person.id);
  res.cookie('umang_pass', person.token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 30 * 24 * 3600 * 1000 });
  res.status(201).json({ url: `/p/${person.token}` });
}));

// `skip` tells a page that is already open that the OTP step has been switched off.
router.post('/api/otp/send', wrap(async (req, res) => {
  if (!otp.configured || !(await settings.get()).askOtp) return res.json({ skip: true });
  const phone = v.phone(req.body.phone);
  if (!phone) return res.status(422).json({ error: 'Enter a 10-digit Indian mobile number.' });
  let sent;
  try {
    sent = await otp.send(phone, req.ip, req.log);
  } catch (err) {
    req.log.error({ err }, 'OTP not sent');
    return res.status(502).json({ error: 'We couldn\'t send the OTP. Wait a minute and try again.' });
  }
  if (sent.error) return res.status(sent.status).json({ error: sent.error });
  res.json({ sent: true, channel: sent.channel }); // sms or whatsapp: the page says where to look
}));
router.post('/api/otp/verify', wrap(async (req, res) => {
  const phone = v.phone(req.body.phone);
  const token = phone && await otp.verify(phone, String(req.body.otp || ''));
  if (!token) return res.status(400).json({ error: 'That OTP is wrong or has expired. Check it, or send it again.' });
  res.json({ token });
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
  res.render('umang-pass.njk', { person, state: JSON.stringify(passState(person, s)) });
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

// The team's Google Sheet reads this: the career fair's players and scores, and the Umang sign-ups.
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
router.get('/api/sheet', wrap(async (req, res) => {
  const key = (req.get('authorization') || '').replace(/^Bearer /, '');
  if (!config.SHEET_KEY || !crypto.timingSafeEqual(digest(key), digest(config.SHEET_KEY))) {
    return res.status(401).json({ error: 'Wrong or missing sheet key.' });
  }
  const [players, scores, umang] = await Promise.all([repos.sheet.players(), repos.sheet.scores(), signups.forSheet(), repos.sheet.markRead()]);
  res.json({ players, scores, umang });
}));

module.exports = router;
