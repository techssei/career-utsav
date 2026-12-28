'use strict';
// The Umang flow end to end over HTTP against a real Postgres (see src/scripts/test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { pool, query } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { createApp } = require('../src/app');
const repos = require('../src/repos');
const config = require('../src/config');
const { signups } = require('../src/umang');
const { phone } = require('../src/lib/validate');

let app;
let staff;
let n = 0;
const PAST = '2020-01-01T00:00:00.000Z';
const FUTURE = '2099-01-01T00:00:00.000Z';
const person = (over = {}) => { n += 1; return { name: 'Aarav Shah', phone: `98${String(n).padStart(8, '0')}`, email: `P${n}@Example.com`, plan: 'mba', ...over }; };
const post = (body) => request(app).post('/api/register').send(body);
const register = async (over) => {
  const r = await post(person(over));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return signups.byToken(r.body.url.split('/').pop());
};
const pass = async (p) => (await request(app).get(`/api/pass/${p.token}`)).body;
const follow = (p, account, done) => request(app).post(`/api/pass/${p.token}/follow`).send({ account, done });
const join = (p) => request(app).post(`/api/pass/${p.token}/join`).send({});
const finish = async (p) => { await follow(p, 'financelab'); await follow(p, 'ssei'); return (await join(p)).body; };
const admin = (method, url, body) => staff[method](`/admin/api${url}`).set('X-Utsav-Admin', '1').send(body);
const set = async (over) => {
  const r = await admin('put', '/settings', { askPlan: true, showContest: true, phase: 'auto', opensAt: FUTURE, ...over });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

test.before(async () => {
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate({ quiet: true });
  await repos.admins.upsert({ username: 'kavya', name: 'Kavya', passwordHash: await bcrypt.hash('stall-password', 4) });
  app = createApp();
  staff = request.agent(app);
  assert.equal((await admin('post', '/login', { username: 'Kavya', password: 'stall-password' })).status, 200);
});
test.beforeEach(() => set());
test.after(() => pool.end());

test('phone numbers: keeps real numbers that start with 91', () => {
  assert.equal(phone('9196396396'), '9196396396');
  assert.equal(phone('+91 98765-43210'), '9876543210');
  assert.equal(phone('098765 43210'), '9876543210');
  assert.equal(phone('12345'), null);
});

test('a new database waits until 29 December, India time, and asks about plans', async () => {
  const r = await query(`SELECT column_name, column_default FROM information_schema.columns WHERE table_name = 'settings' AND column_name IN ('opens_at', 'phase', 'ask_plan')`);
  const d = Object.fromEntries(r.rows.map((x) => [x.column_name, x.column_default]));
  assert.equal(new Date((await query(`SELECT ${d.opens_at} AS t`)).rows[0].t).toISOString(), '2026-12-28T18:30:00.000Z');
  assert.match(d.phase, /auto/);
  assert.equal(d.ask_plan, 'true');
});

test('bad details are explained field by field; student or parent is gone', async () => {
  const r = await post({ name: ' ', phone: '123', email: 'nope', plan: '' });
  assert.equal(r.status, 422);
  assert.deepEqual(Object.keys(r.body.errors).sort(), ['email', 'name', 'phone', 'plan']);
  const page = (await request(app).get('/')).text;
  assert.ok(!/parent/i.test(page) && !page.includes('<select'));
});

test('the future plans question can be turned off', async () => {
  assert.ok((await request(app).get('/')).text.includes('name="plan"'));
  await set({ askPlan: false });
  assert.ok(!(await request(app).get('/')).text.includes('name="plan"'));
  assert.equal((await register({ plan: undefined })).plan, null);
  assert.equal((await register({ plan: 'job' })).plan, 'job', 'a form opened before the switch still saves its answer');
  await set();
  const offered = [...(await request(app).get('/')).text.matchAll(/name="plan" value="(\w+)"/g)].map((m) => m[1]);
  assert.equal(offered.length, 4);
  for (const plan of offered) assert.equal((await register({ plan })).plan, plan, 'every choice on the page can be saved');
});

test('waitlist: both Instagram ticks come first, and the code never reaches the phone', async () => {
  const p = await register();
  assert.equal((await pass(p)).step, 'follow');
  assert.equal((await join(p)).body.step, 'follow', 'no skipping');
  const links = [...(await request(app).get(`/p/${p.token}`)).text.matchAll(/data-account="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ['financelab', 'ssei'], 'the page sends the names the server knows');
  await follow(p, 'financelab');
  await follow(p, 'financelab');
  assert.equal((await join(p)).body.step, 'follow', 'the same one twice is not both');
  assert.equal((await follow(p, 'someone-else')).status, 422);
  await follow(p, 'ssei');
  await follow(p, 'ssei', false);
  assert.equal((await join(p)).body.step, 'follow', 'unticking counts');
  await follow(p, 'ssei');
  const s = (await join(p)).body;
  assert.deepEqual([s.step, s.code], ['waitlist', null]);
  assert.ok(!(await request(app).get(`/p/${p.token}`)).text.includes(p.code), 'not in the page source either');
});

test('codes open on the set date, by hand, or not at all; only for people who finished', async () => {
  const [done, half] = [await register(), await register()];
  await finish(done);
  await follow(half, 'ssei');
  await set({ opensAt: PAST });
  assert.deepEqual([(await pass(done)).step, (await pass(done)).code], ['code', done.code]);
  assert.deepEqual([(await pass(half)).step, (await pass(half)).code], ['follow', null]);
  await set({ opensAt: PAST, phase: 'waitlist' });
  assert.equal((await pass(done)).code, null);
  await set({ opensAt: FUTURE, phase: 'open' });
  assert.equal((await pass(done)).code, done.code);
  assert.equal((await pass(half)).opensAt, null, 'no countdown once open');
  await set();
  assert.equal((await pass(half)).opensAt, FUTURE);
});

test('staff confirm a code once; the phone shows it; undo works', async () => {
  const p = await register();
  const confirm = () => admin('post', `/people/${p.id}/confirm`, {});
  await finish(p);
  assert.equal((await confirm()).status, 409, 'not while it is still a waitlist');
  await set({ phase: 'open' });
  const both = await Promise.all([confirm(), confirm()]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'two staff at once: one band');
  assert.match(both.find((r) => r.status === 409).body.error, /already used \(Kavya\)/);
  assert.equal((await pass(p)).step, 'confirmed');
  assert.equal((await admin('delete', `/people/${p.id}`)).status, 409, 'someone with a band cannot be removed and come back for another');
  await admin('delete', `/people/${p.id}/confirm`);
  assert.equal((await pass(p)).step, 'code');

  const half = await register();
  assert.equal((await admin('post', `/people/${half.id}/confirm`, {})).status, 409, 'unfinished sign-ups cannot be confirmed');
});

test('one code per phone number; signing up again brings you back', async () => {
  const me = person();
  const a = await post(me);
  const b = await post({ ...me, name: 'aarav', phone: `+91${me.phone}`, email: me.email.toLowerCase() });
  assert.equal(a.body.url, b.body.url);
  assert.ok((await post({ ...me, email: 'other@example.com' })).body.errors.phone);
  const cookie = a.headers['set-cookie'][0].split(';')[0];
  assert.equal((await request(app).get('/').set('Cookie', cookie)).headers.location, a.body.url);
  assert.equal((await request(app).get('/?new=1').set('Cookie', cookie)).status, 200);
});

test('100 people at once all get different codes, and the same person twice at once gets one', async () => {
  const all = await Promise.all(Array.from({ length: 100 }, () => register()));
  assert.equal(new Set(all.map((p) => p.code)).size, 100);
  const me = person();
  const twice = await Promise.all([post(me), post(me), post(me)]);
  assert.equal(new Set(twice.map((r) => r.body.url)).size, 1);
});

test('a live admin screen misses nobody', async () => {
  const seen = new Set();
  let rev = (await admin('get', '/changes')).body.rev;
  let done = false;
  const poll = async () => { const r = (await admin('get', `/changes?rev=${rev}`)).body; r.people.forEach((p) => seen.add(p.id)); rev = r.rev; };
  const poller = (async () => { while (!done) await poll(); })();
  const made = await Promise.all(Array.from({ length: 40 }, () => register()));
  done = true;
  await poller;
  await poll();
  for (const p of made) assert.ok(seen.has(p.id), `missed ${p.id}`);
  assert.deepEqual((await admin('get', `/changes?rev=${rev}`)).body.people, []);
});

test('a removed person loses their page and can sign up again', async () => {
  const me = person();
  const p = await register(me);
  await admin('delete', `/people/${p.id}`);
  assert.equal((await request(app).get(`/p/${p.token}`)).status, 404);
  assert.notEqual((await register(me)).code, p.code);
});

test('the Google Sheet feed keeps career fair players and Umang sign-ups apart', async () => {
  await query("INSERT INTO players (token, code, name, phone, email, role) VALUES ('old', '1234', 'Old Player', '9000000001', 'old@example.com', 'student')");
  const p = await register({ name: 'Umang Person' });
  const feed = (await request(app).get('/api/sheet').set('Authorization', `Bearer ${config.SHEET_KEY}`)).body;
  assert.deepEqual(feed.players.map((x) => x.Name), ['Old Player']);
  const mine = feed.umang.find((x) => x.Name === 'Umang Person');
  assert.equal(mine['Future plans'], 'MBA');
  assert.ok(!Object.values(mine).includes(p.code) && !JSON.stringify(feed.umang).includes(p.token), 'no band code or private link in the sheet');
});

test('the story contest can be turned off', async () => {
  const p = await register();
  assert.equal((await pass(p)).contest, true);
  await set({ showContest: false, phase: 'open' });
  assert.equal((await pass(p)).contest, false);
  assert.ok(!(await request(app).get('/')).text.includes('voucher'));
});

test('old career fair addresses lead to the Umang page', async () => {
  for (const url of ['/play/', '/play/host', '/leaderboard']) assert.equal((await request(app).get(url)).headers.location, '/', url);
});

test('staff logins can come from ADMIN_USERS (hashes only)', async () => {
  const users = require('../src/lib/admin-users');
  await users.load(`dev|Dev|${await bcrypt.hash('another-password', 4)}`);
  const login = (password) => request(app).post('/admin/api/login').set('X-Utsav-Admin', '1').send({ username: 'dev', password });
  assert.equal((await login('another-password')).status, 200);
  assert.equal((await login('wrong')).status, 401);
  assert.throws(() => users.parse('dev|Dev|plain-password'));
  // Kavya is not on that list: her login and her open session both stop.
  assert.equal((await admin('get', '/changes')).status, 401);
  await users.load(`kavya|Kavya|${await bcrypt.hash('stall-password', 4)}`);
  assert.equal((await admin('post', '/login', { username: 'kavya', password: 'stall-password' })).status, 200);
});

test('staff area needs a login, and changes need the admin header', async () => {
  assert.equal((await request(app).get('/admin')).headers.location, '/admin/login');
  for (const url of ['/admin/api/changes', '/admin/export.csv']) assert.notEqual((await request(app).get(url)).status, 200);
  assert.equal((await request(app).put('/admin/api/settings').set('X-Utsav-Admin', '1').send({})).status, 401);
  assert.equal((await staff.put('/admin/api/settings').send({})).status, 403);
  assert.equal((await staff.get('/admin')).status, 200);
});

test('names can\'t inject HTML or spreadsheet formulas, and pages stay out of search', async () => {
  const p = await register({ name: '=1+1"><script>x</script>' });
  const page = await request(app).get(`/p/${p.token}`);
  assert.ok(!page.text.includes('<script>x'));
  assert.equal(page.headers['x-robots-tag'], 'noindex, nofollow');
  assert.ok((await staff.get('/admin/export.csv')).text.includes('"\'=1+1""><script>'));
});
