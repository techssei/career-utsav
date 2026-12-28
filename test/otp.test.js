'use strict';
// The OTP step, and moving a database that already has sign-ups to this version. Nothing is really sent:
// fetch is replaced, and the test keys are not real.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { pool, query } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { createApp } = require('../src/app');
const repos = require('../src/repos');

const DIR = path.join(__dirname, '..', 'src', 'db', 'migrations');
const app = createApp();
const staff = request.agent(app);
let sent = [];
let gupshup = () => Response.json({ status: 'success', messageId: 'm1' }, { status: 202 });
let before;
const person = (phone) => ({ name: 'Riya Sen', phone, email: `${phone}@example.com`, plan: 'mba' });
const post = (url, body) => request(app).post(url).send(body);
const set = async (over) => assert.equal((await staff.put('/admin/api/settings').set('X-Utsav-Admin', '1')
  .send({ askPlan: true, showContest: true, phase: 'open', opensAt: '2020-01-01T00:00:00.000Z', askOtp: true, ...over })).status, 200);
const code = () => JSON.parse(sent.at(-1).template).params[0];

test.before(async () => {
  global.fetch = async (url, o) => { sent.push({ url, key: o.headers.apikey, ...Object.fromEntries(o.body) }); return gupshup(); };
  // The database as it is live now: every migration before this one, with people in each state.
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await query('CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.sql') && x < '005').sort()) {
    await query(fs.readFileSync(path.join(DIR, f), 'utf8'));
    await query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
  }
  await query(`INSERT INTO signups (token, code, name, phone, email, plan, followed, joined_at, confirmed_at) VALUES
    ('old-half-aaaaaaaaaaaaaaa', '1111', 'Half Done', '9811111111', 'half@example.com', 'job', '{financelab}', NULL, NULL),
    ('old-wait-aaaaaaaaaaaaaaa', '2222', 'On List', '9822222222', 'wait@example.com', 'masters', '{financelab,ssei}', now(), NULL),
    ('old-band-aaaaaaaaaaaaaaa', '3333', 'Has Band', '9833333333', 'band@example.com', NULL, '{financelab,ssei}', now(), now())`);
  before = (await query('SELECT * FROM signups ORDER BY id')).rows;
  await migrate({ quiet: true });
  await repos.admins.upsert({ username: 'kavya', name: 'Kavya', passwordHash: await bcrypt.hash('stall-password', 4) });
  await staff.post('/admin/api/login').set('X-Utsav-Admin', '1').send({ username: 'kavya', password: 'stall-password' });
});
test.beforeEach(async () => { sent = []; await query('DELETE FROM otps'); await set(); });
test.after(() => pool.end());

test('people who already signed up keep everything, even with OTP on', async () => {
  const after = (await query('SELECT * FROM signups ORDER BY id')).rows;
  assert.deepEqual(after.map(({ phone_verified_at, utm_source, utm_medium, utm_campaign, ...r }) => r), before, 'no row changed');
  assert.ok(after.every((r) => r.utm_source === null && r.utm_medium === null && r.utm_campaign === null), 'UTM left blank');
  const step = async (t) => (await request(app).get(`/api/pass/${t}`)).body;
  assert.equal((await step('old-half-aaaaaaaaaaaaaaa')).step, 'follow');
  assert.deepEqual([(await step('old-wait-aaaaaaaaaaaaaaa')).step, (await step('old-wait-aaaaaaaaaaaaaaa')).code], ['code', '2222']);
  assert.equal((await step('old-band-aaaaaaaaaaaaaaa')).step, 'confirmed');
  assert.ok((await request(app).get('/p/old-wait-aaaaaaaaaaaaaaa')).text.includes('Show this at the'), 'the old link opens the new page');
  assert.equal((await request(app).get('/').set('Cookie', 'umang_pass=old-wait-aaaaaaaaaaaaaaa')).headers.location, '/p/old-wait-aaaaaaaaaaaaaaa', 'scanning the QR code again too');
  await request(app).post('/api/pass/old-half-aaaaaaaaaaaaaaa/follow').send({ account: 'ssei', done: true });
  assert.equal((await post('/api/pass/old-half-aaaaaaaaaaaaaaa/join', {})).body.code, '1111', 'someone halfway can finish without an OTP');
  const csv = (await staff.get('/admin/export.csv')).text;
  assert.ok(csv.includes("Another master's degree") && csv.includes('Get a job'), 'old answers keep their names');
  assert.equal(sent.length, 0);
});

test('an OTP is sent the way Gupshup asks, and is needed to sign up', async () => {
  const me = person('9844444444');
  assert.ok((await request(app).get('/')).text.includes('id="otp-send"'));
  assert.ok((await post('/api/register', me)).body.needOtp);
  assert.deepEqual((await post('/api/otp/send', { phone: me.phone })).body, { sent: true, channel: 'whatsapp' });
  const m = sent[0];
  assert.deepEqual([m.url, m.key, m.channel, m.source, m['src.name'], m.destination], ['https://api.gupshup.io/wa/api/v1/template/msg', 'test', 'whatsapp', '919000000000', 'TestApp', '919844444444']);
  const t = JSON.parse(m.template);
  assert.equal(t.id, 'template-1');
  assert.match(t.params[0], /^\d{6}$/);
  assert.deepEqual(t.params, [code(), code()]);
  assert.ok(!JSON.stringify((await query('SELECT * FROM otps')).rows).includes(code()), 'not stored readably');
  const { token } = (await post('/api/otp/verify', { phone: me.phone, otp: code() })).body;
  assert.equal((await post('/api/register', { ...person('9855555555'), otpToken: token })).status, 422, 'only for the number it was sent to');
  assert.equal((await post('/api/register', { ...me, otpToken: `${Date.now() + 9e9}.${token.split('.')[1]}` })).status, 422, 'can\'t be extended');
  assert.equal((await post('/api/register', { ...me, otpToken: token })).status, 201);
  assert.ok((await query('SELECT phone_verified_at FROM signups WHERE phone = $1', [me.phone])).rows[0].phone_verified_at);
  assert.equal((await post('/api/otp/verify', { phone: me.phone, otp: code() })).status, 400, 'works once');
});

test('wrong, too many and expired OTPs are refused; a new one replaces the old', async () => {
  const phone = '9866666666';
  const wrong = () => String((Number(code()) + 1) % 1000000).padStart(6, '0');
  await post('/api/otp/send', { phone });
  const tries = await Promise.all(Array.from({ length: 8 }, () => post('/api/otp/verify', { phone, otp: wrong() })));
  assert.ok(tries.every((r) => r.status === 400));
  assert.equal((await post('/api/otp/verify', { phone, otp: code() })).status, 400, 'right, but after 5 wrong tries');
  await post('/api/otp/send', { phone });
  await query("UPDATE otps SET expires_at = now() - interval '1 second'");
  assert.equal((await post('/api/otp/verify', { phone, otp: code() })).status, 400, 'expired');
  await post('/api/otp/send', { phone });
  assert.equal((await post('/api/otp/verify', { phone, otp: code() })).status, 200);
});

test('if Gupshup fails the student is told; switched off, sign-up works without it', async () => {
  const good = gupshup;
  gupshup = () => Response.json({ status: 'error', message: 'Invalid template' }, { status: 400 });
  assert.equal((await post('/api/otp/send', { phone: '9877777777' })).status, 502);
  gupshup = good;
  await set({ askOtp: false });
  sent = [];
  assert.deepEqual((await post('/api/otp/send', { phone: '9877777777' })).body, { skip: true });
  assert.equal(sent.length, 0);
  assert.ok(!(await request(app).get('/')).text.includes('id="otp-send"'));
  assert.equal((await post('/api/register', person('9877777777'))).status, 201);
});
