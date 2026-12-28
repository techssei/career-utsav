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
const content = require('../content');
const { settings, signups } = require('../umang');
const otp = require('../otp');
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
  cookie: { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 24 * 60 * 60 * 1000, path: '/admin' }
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

router.get('/', (req, res) => res.render('admin.njk', { admin: req.admin, otpReady: otp.configured, otpChannel: otp.channel, otpBackup: otp.backup }));

// The live feed. Send the last revision seen; get back only what changed since. Settings always
// come along: codes can open by the clock, which changes no row.
router.get('/api/changes', wrap(async (req, res) => {
  const rev = await repos.currentRev();
  const since = revParam(req);
  const [people, s] = await Promise.all([rev === since ? [] : signups.changedSince(since), settings.get()]);
  res.json({ rev, people, settings: s });
}));

const personId = (req) => Number(req.params.id);
router.post('/api/people/:id(\\d{1,9})/confirm', wrap(async (req, res) => {
  if (!(await settings.get()).open) return res.status(409).json({ error: 'Codes are not open yet. Open them in the Settings tab first.' });
  if (await signups.confirm(personId(req), req.admin.id)) return res.json({ ok: true });
  const p = await signups.byId(personId(req));
  if (!p) return res.status(404).json({ error: 'This person was removed.' });
  res.status(409).json({ error: p.confirmed_at ? `This code was already used (${p.confirmed_name || 'staff'}). Don't give a second band.` : 'They haven\'t finished the Instagram step yet, so they have no code to show.' });
}));
router.delete('/api/people/:id(\\d{1,9})/confirm', wrap(async (req, res) => {
  await signups.unconfirm(personId(req));
  req.log.info({ adminId: req.admin.id, signupId: personId(req) }, 'confirmation undone');
  res.json({ ok: true });
}));
router.delete('/api/people/:id(\\d{1,9})', wrap(async (req, res) => {
  if (!(await signups.remove(personId(req)))) return res.status(409).json({ error: 'They already have a band, or were already removed.' });
  req.log.info({ adminId: req.admin.id, signupId: personId(req) }, 'signup removed');
  res.json({ ok: true });
}));

router.put('/api/settings', wrap(async (req, res) => {
  const { data, errors } = v.check(v.eventSettings, req.body);
  if (errors) return res.status(422).json({ error: Object.values(errors)[0] });
  await settings.save(data);
  req.log.info({ adminId: req.admin.id, ...data }, 'settings changed');
  res.json(await settings.get());
}));

// A leading quote stops Excel running a name like "=1+1" as a formula.
function csvCell(x) {
  let s = x == null ? '' : x instanceof Date ? x.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : String(x);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
router.get('/export.csv', wrap(async (_req, res) => {
  const head = ['Code', 'Name', 'Phone', 'Email', 'Future plans', 'Status', 'Signed up', 'Joined', 'Band given', 'Given by', 'Phone checked by OTP',
    'UTM source', 'UTM medium', 'UTM campaign'];
  const label = (id) => (content.plans.find((p) => p.id === id) || {}).label || id;
  // Sign-ups from before UTM tracking have no UTM values: those cells stay blank.
  const lines = (await signups.all()).map((p) => [p.code, p.name, p.phone, p.email, label(p.plan),
    p.confirmed_at ? 'Band given' : p.joined_at ? 'Joined' : 'Not finished', p.created_at, p.joined_at, p.confirmed_at, p.confirmed_name, p.phone_verified_at ? 'Yes' : 'No',
    p.utm_source, p.utm_medium, p.utm_campaign]);
  res.attachment(`ssei-umang-${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}.csv`);
  res.type('text/csv').send(`\uFEFF${[head, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n')}`);
}));

module.exports = router;
