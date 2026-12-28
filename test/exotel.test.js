'use strict';
// OTPs by SMS through Exotel, the WhatsApp backup, and the limits that keep the SMS bill safe.
// Nothing is really sent: fetch is replaced, and the keys are not real.
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { pool, query } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { createApp } = require('../src/app');
const repos = require('../src/repos');
const config = require('../src/config');
const limit = require('../src/lib/limit');
const otp = require('../src/otp');

// The approved DLT template (1207178402645853980), exactly as registered in Exotel > SMS Templates,
// blank lines included. %d is the code.
const TEMPLATE = 'Dear Customer,\n\nYour SSEI verification code is %d.\n\nThis OTP is valid for 10 minutes. Please do not share it with anyone.\n\n- Sanjay Saraf Education Institute (SSEI)';
const EXOTEL_URL = 'https://api.exotel.com/v1/Accounts/ssei62/Sms/send.json';
const GUPSHUP_URL = 'https://api.gupshup.io/wa/api/v1/template/msg';

const app = createApp();
const staff = request.agent(app);
let sent = [];
const ok = (sid = 'sms-1') => Response.json({ SMSMessage: { Sid: sid, Status: 'queued' } });
let exotel = () => ok();
let gupshup = () => Response.json({ status: 'success', messageId: 'w1' }, { status: 202 });
const post = (url, body) => request(app).post(url).send(body);
const person = (phone) => ({ name: 'Riya Sen', phone, email: `${phone}@example.com`, plan: 'mba' });
const set = async (over) => assert.equal((await staff.put('/admin/api/settings').set('X-Utsav-Admin', '1')
  .send({ askPlan: true, showContest: true, phase: 'open', opensAt: '2020-01-01T00:00:00.000Z', askOtp: true, ...over })).status, 200);
const sms = () => sent.filter((m) => m.url === EXOTEL_URL);
const wa = () => sent.filter((m) => m.url === GUPSHUP_URL);
const smsCode = (m = sms().at(-1)) => m.Body.match(/code is (\d{6})\./)[1];
const saved = { ...config };
const without = async (keys, fn) => {
  for (const k of keys) config[k] = undefined;
  try { return await fn(); } finally { for (const k of keys) config[k] = saved[k]; }
};

test.before(async () => {
  config.EXOTEL_API_KEY = 'exo-key';
  config.EXOTEL_API_TOKEN = 'exo-token';
  Object.assign(saved, config);
  global.fetch = async (url, o) => {
    const m = { url, method: o.method, headers: o.headers, timeout: !!o.signal, ...Object.fromEntries(o.body) };
    sent.push(m);
    return url === EXOTEL_URL ? exotel(m) : gupshup(m);
  };
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate({ quiet: true });
  await repos.admins.upsert({ username: 'kavya', name: 'Kavya', passwordHash: await bcrypt.hash('stall-password', 4) });
  await staff.post('/admin/api/login').set('X-Utsav-Admin', '1').send({ username: 'kavya', password: 'stall-password' });
});
test.beforeEach(async () => {
  sent = [];
  exotel = () => ok();
  await query('DELETE FROM otps; DELETE FROM rate_hits;');
  await set();
});
test.after(() => { limit.inTests = false; return pool.end(); });

test('the SMS goes to Exotel exactly as DLT needs it: sender, entity, template and the approved words', async () => {
  const phone = '9812345678';
  const r = await post('/api/otp/send', { phone });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { sent: true, channel: 'sms' });
  assert.equal(sent.length, 1, 'one message, and no WhatsApp when SMS worked');
  const m = sent[0];
  assert.equal(m.url, EXOTEL_URL);
  assert.equal(m.method, 'POST');
  assert.equal(m.headers.Authorization, `Basic ${Buffer.from('exo-key:exo-token').toString('base64')}`);
  assert.equal(m.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.ok(m.timeout, 'gives up instead of hanging');
  assert.equal(m.From, 'SSEIED');
  assert.equal(m.To, '+919812345678');
  assert.equal(m.DltEntityId, '1201178378590097903');
  assert.equal(m.DltTemplateId, '1207178402645853980');
  assert.equal(m.SmsType, 'transactional');
  assert.equal(m.Priority, 'high');
  const code = smsCode(m);
  assert.match(code, /^\d{6}$/);
  assert.equal(m.Body, TEMPLATE.replace('%d', code), 'word for word, line breaks included');
  assert.equal(otp.smsText('123456'), TEMPLATE.replace('%d', '123456'));
  assert.ok(!JSON.stringify(r.body).includes('exo-'), 'the key never reaches the page');
  assert.ok(!JSON.stringify((await query('SELECT * FROM otps')).rows).includes(code), 'the code is not stored readably');
});

test('the OTP lasts 10 minutes, as the SMS says, and then signs the person up', async () => {
  const phone = '9812345679';
  await post('/api/otp/send', { phone });
  const { s } = (await query('SELECT extract(epoch FROM expires_at - now())::float8 AS s FROM otps WHERE phone = $1', [phone])).rows[0];
  assert.ok(s > 590 && s <= 600, `expires in ${s}s`);
  assert.equal(otp.EXPIRY_MIN, 10);
  await query("UPDATE otps SET expires_at = now() + interval '30 seconds'"); // 9.5 minutes later: still good
  const { token } = (await post('/api/otp/verify', { phone, otp: smsCode() })).body;
  assert.ok(token);
  const reg = await post('/api/register', { ...person(phone), otpToken: token });
  assert.equal(reg.status, 201);
  assert.ok((await query('SELECT phone_verified_at FROM signups WHERE phone = $1', [phone])).rows[0].phone_verified_at);
});

test('an expired, wrong or reused OTP is refused', async () => {
  const phone = '9812345680';
  await post('/api/otp/send', { phone });
  const code = smsCode();
  await query("UPDATE otps SET expires_at = now() - interval '1 second'");
  assert.equal((await post('/api/otp/verify', { phone, otp: code })).status, 400, 'after 10 minutes');
  await post('/api/otp/send', { phone });
  assert.equal((await post('/api/otp/verify', { phone, otp: code })).status, 400, 'the old code stops working when a new one is sent');
  for (const bad of ['', '12345', '1234567', 'abcdef', null, { $gt: '' }]) {
    assert.equal((await post('/api/otp/verify', { phone, otp: bad })).status, 400, `refuses ${JSON.stringify(bad)}`);
  }
  assert.equal((await post('/api/otp/verify', { phone: 'nope', otp: smsCode() })).status, 400, 'needs a real number');
  assert.equal((await post('/api/otp/verify', { phone, otp: smsCode() })).status, 400, 'after 5 wrong tries even the right code fails');
  await post('/api/otp/send', { phone });
  assert.equal((await post('/api/otp/verify', { phone, otp: smsCode() })).status, 200);
  assert.equal((await post('/api/otp/verify', { phone, otp: smsCode() })).status, 400, 'works once');
});

test('numbers are checked before any SMS is paid for', async () => {
  for (const phone of ['12345', '5812345678', '98123456789', '', null, { a: 1 }, ['9812345678', '9812345679']]) {
    assert.equal((await post('/api/otp/send', { phone })).status, 422, `refuses ${JSON.stringify(phone)}`);
  }
  assert.equal(sent.length, 0);
  await post('/api/otp/send', { phone: '+91 98123-45681' });
  assert.equal(sms()[0].To, '+919812345681', 'a typed +91 or spaces are cleaned first');
});

test('if Exotel refuses, the OTP goes on WhatsApp with the same code', async () => {
  for (const fail of [
    () => Response.json({ RestException: { Status: 401, Message: 'Authentication failed' } }, { status: 401 }),
    () => Response.json({ RestException: { Status: 400, Message: 'DLT template mismatch' } }, { status: 400 }),
    () => Response.json({ SMSMessage: { Sid: 's', Status: 'failed', DetailedStatus: 'DLT_FAILED' } }),
    () => Response.json({}),
    () => new Response('<html>gateway down</html>', { status: 502 }),
    () => { throw new TypeError('fetch failed'); }
  ]) {
    sent = [];
    exotel = fail;
    await query('DELETE FROM rate_hits');
    const r = await post('/api/otp/send', { phone: '9812345682' });
    assert.deepEqual(r.body, { sent: true, channel: 'whatsapp' });
    assert.equal(sms().length, 1);
    assert.equal(wa().length, 1);
    assert.deepEqual(JSON.parse(wa()[0].template).params, [smsCode(), smsCode()], 'the code in the WhatsApp matches the one stored');
    assert.equal((await post('/api/otp/verify', { phone: '9812345682', otp: smsCode() })).status, 200);
  }
});

test('if Exotel refuses and there is no WhatsApp backup, the student is told, without details', async () => {
  exotel = () => Response.json({ RestException: { Status: 401, Message: 'Authentication failed for exo-key' } }, { status: 401 });
  await without(['GUPSHUP_API_KEY'], async () => {
    const r = await post('/api/otp/send', { phone: '9812345683' });
    assert.equal(r.status, 502);
    assert.equal(r.body.error, 'We couldn\'t send the OTP. Wait a minute and try again.');
    assert.ok(!JSON.stringify(r.body).includes('exo-key'));
    assert.equal(wa().length, 0);
  });
  exotel = () => Response.json({ SMSMessage: { Sid: 's', Status: 'failed' } });
  gupshup = () => Response.json({ status: 'error', message: 'Invalid template' }, { status: 400 });
  try {
    assert.equal((await post('/api/otp/send', { phone: '9812345684' })).status, 502, 'both down');
  } finally {
    gupshup = () => Response.json({ status: 'success', messageId: 'w1' }, { status: 202 });
  }
});

test('which channel is used depends on what is set up; with neither, the OTP step stays off', async () => {
  assert.equal(otp.channel, 'sms');
  await without(['GUPSHUP_API_KEY'], async () => {
    assert.equal(otp.channel, 'sms', 'Exotel alone is enough');
    assert.deepEqual((await post('/api/otp/send', { phone: '9812345685' })).body, { sent: true, channel: 'sms' });
    const page = (await staff.get('/admin')).text;
    assert.match(page, /By SMS \(Exotel\)\./);
    assert.ok(!page.includes('WhatsApp as the backup'), 'no backup claimed when there is none');
  });
  assert.match((await staff.get('/admin')).text, /By SMS \(Exotel\), with WhatsApp as the backup\./);
  for (const k of ['EXOTEL_API_KEY', 'EXOTEL_API_TOKEN', 'EXOTEL_ACCOUNT_SID', 'EXOTEL_SENDER_ID', 'EXOTEL_DLT_ENTITY_ID', 'EXOTEL_DLT_TEMPLATE_ID']) {
    await without([k], async () => assert.equal(otp.channel, 'whatsapp', `without ${k}, Exotel is not used`));
  }
  await without(['EXOTEL_API_KEY'], async () => {
    sent = [];
    await query('DELETE FROM rate_hits');
    assert.deepEqual((await post('/api/otp/send', { phone: '9812345686' })).body, { sent: true, channel: 'whatsapp' });
    assert.equal(sms().length, 0);
    assert.match((await staff.get('/admin')).text, /By WhatsApp \(Gupshup\)/);
  });
  await without(['EXOTEL_API_KEY', 'GUPSHUP_API_KEY'], async () => {
    sent = [];
    assert.equal(otp.configured, false);
    assert.deepEqual((await post('/api/otp/send', { phone: '9812345687' })).body, { skip: true });
    assert.ok(!(await request(app).get('/')).text.includes('id="otp-send"'), 'no OTP box on the form');
    assert.equal((await post('/api/register', person('9812345687'))).status, 201, 'sign-up still works');
    const page = (await staff.get('/admin')).text;
    assert.match(page, /name="askOtp" disabled/);
    assert.match(page, /Needs the Exotel \(SMS\) or Gupshup \(WhatsApp\) details/);
    assert.equal(sent.length, 0);
  });
});

test('with the switch off, nothing is sent and no OTP is asked for', async () => {
  await set({ askOtp: false });
  assert.deepEqual((await post('/api/otp/send', { phone: '9812345688' })).body, { skip: true });
  assert.equal(sent.length, 0);
  assert.ok(!(await request(app).get('/')).text.includes('id="otp-send"'));
  assert.equal((await post('/api/register', person('9812345688'))).status, 201);
});

test('with the switch on, sign-up needs an OTP for that exact number', async () => {
  const me = person('9812345689');
  assert.ok((await request(app).get('/')).text.includes('id="otp-send"'));
  const r = await post('/api/register', me);
  assert.equal(r.status, 422);
  assert.ok(r.body.needOtp);
  await post('/api/otp/send', { phone: me.phone });
  const { token } = (await post('/api/otp/verify', { phone: me.phone, otp: smsCode() })).body;
  assert.equal((await post('/api/register', { ...person('9812345690'), otpToken: token })).status, 422, 'another number');
  assert.equal((await post('/api/register', { ...me, otpToken: 'x.y' })).status, 422, 'a made-up token');
  assert.equal((await post('/api/register', { ...me, otpToken: `${Date.now() - 1}.${token.split('.')[1]}` })).status, 422, 'an old token');
  assert.equal((await post('/api/register', { ...me, otpToken: token })).status, 201);
});

test('limits: 3 OTPs per number per 10 minutes, 300 per network, 3000 per hour for the whole site', async () => {
  limit.inTests = true;
  try {
    for (let i = 0; i < 3; i++) assert.equal((await post('/api/otp/send', { phone: '9812345691' })).status, 200);
    const fourth = await post('/api/otp/send', { phone: '9812345691' });
    assert.equal(fourth.status, 429);
    assert.match(fourth.body.error, /3 OTPs/);
    assert.equal(sms().length, 3, 'the fourth was never sent');
    await query("UPDATE rate_hits SET at = now() - interval '11 minutes' WHERE key = 'otp:9812345691'");
    assert.equal((await post('/api/otp/send', { phone: '9812345691' })).status, 200, 'fine again after 10 minutes');

    const ipKey = (await query("SELECT key FROM rate_hits WHERE key LIKE 'otp-ip:%' LIMIT 1")).rows[0].key;
    await query('DELETE FROM rate_hits');
    await query('INSERT INTO rate_hits (key) SELECT $1 FROM generate_series(1, 300)', [ipKey]);
    sent = [];
    const net = await post('/api/otp/send', { phone: '9812345692' });
    assert.equal(net.status, 429);
    assert.match(net.body.error, /this network/);

    await query('DELETE FROM rate_hits');
    await query("INSERT INTO rate_hits (key) SELECT 'otp-all' FROM generate_series(1, 3000)");
    const all = await post('/api/otp/send', { phone: '9812345693' });
    assert.equal(all.status, 429);
    assert.match(all.body.error, /a lot of OTPs/);
    await query("UPDATE rate_hits SET at = now() - interval '61 minutes' WHERE key = 'otp-all'");
    assert.equal((await post('/api/otp/send', { phone: '9812345693' })).status, 200, 'fine again after an hour');
    assert.equal(sent.filter((m) => m.To === '+919812345692').length, 0, 'nothing sent while limited');
  } finally { limit.inTests = false; }
});

test('limits kept from the audit: sign-ups and staff logins are counted in the database', async () => {
  limit.inTests = true;
  try {
    assert.equal((await post('/api/register', person('9812345694'))).status, 422, 'OTP is on, but the attempt is counted');
    const key = (await query("SELECT key FROM rate_hits WHERE key LIKE 'signup:%' LIMIT 1")).rows[0].key;
    await query('INSERT INTO rate_hits (key) SELECT $1 FROM generate_series(1, 3000)', [key]);
    const r = await post('/api/register', person('9812345695'));
    assert.equal(r.status, 429);
    assert.match(r.body.error, /Too many sign-ups/);

    const login = (password) => request(app).post('/admin/api/login').set('X-Utsav-Admin', '1').send({ username: 'kavya', password });
    await login('wrong-password');
    const ip = (await query("SELECT key FROM rate_hits WHERE key LIKE 'admin-fail:%' AND key NOT LIKE '%|%' LIMIT 1")).rows[0].key;
    await query('DELETE FROM rate_hits');
    await query('INSERT INTO rate_hits (key) SELECT $1 FROM generate_series(1, 49)', [ip]);
    assert.equal((await login('stall-password')).status, 200, 'under 50 failures from a network: still works');
    await query('INSERT INTO rate_hits (key) VALUES ($1)', [ip]);
    assert.equal((await login('stall-password')).status, 429, '50 failures from one network in 15 minutes: locked, even with the right password');
    await query('DELETE FROM rate_hits');
    for (let i = 0; i < 10; i++) await login('wrong-password');
    assert.equal((await login('stall-password')).status, 429, '10 failures for one login: locked');
  } finally { limit.inTests = false; }
});

test('old limit records are cleared, so the table stays small', async () => {
  await query("INSERT INTO rate_hits (key, at) VALUES ('old', now() - interval '2 days'), ('new', now())");
  await limit.prune();
  assert.deepEqual((await query('SELECT key FROM rate_hits ORDER BY key')).rows.map((r) => r.key), ['new']);
});
