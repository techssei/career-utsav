'use strict';
// UTM tracking: utm_source, utm_medium and utm_campaign are saved with each new sign-up and shown in the
// admin's Download list. Sign-ups from before stay as they were, with those cells blank.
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
const { check, signup } = require('../src/lib/validate');

const DIR = path.join(__dirname, '..', 'src', 'db', 'migrations');
const app = createApp();
const staff = request.agent(app);
let n = 0;
const person = (over = {}) => { n += 1; return { name: 'Aarav Shah', phone: `97${String(n).padStart(8, '0')}`, email: `u${n}@example.com`, plan: 'mba', ...over }; };
const post = (body) => request(app).post('/api/register').send(body);
const row = async (phone) => (await query('SELECT utm_source, utm_medium, utm_campaign FROM signups WHERE phone = $1', [phone])).rows[0];

/** The Download list as rows of cells (quotes and BOM removed). */
async function csv() {
  const text = (await staff.get('/admin/export.csv')).text.replace(/^\uFEFF/, '');
  const rows = [];
  let cell = ''; let line = []; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { line.push(cell); cell = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { line.push(cell); rows.push(line); line = []; cell = ''; i++; }
    else cell += c;
  }
  line.push(cell); rows.push(line);
  const [head, ...body] = rows;
  return { head, people: body.map((l) => Object.fromEntries(head.map((h, i) => [h, l[i]]))) };
}

let before;
test.before(async () => {
  // The live database as it is now: every migration before UTM, with people already signed up.
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await query('CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.sql') && x < '006').sort()) {
    await query(fs.readFileSync(path.join(DIR, f), 'utf8'));
    await query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
  }
  await query(`INSERT INTO signups (token, code, name, phone, email, plan, followed, joined_at, confirmed_at, phone_verified_at) VALUES
    ('old-utm-aaaaaaaaaaaaaaaa', '4444', 'Before Utm', '9844444440', 'before@example.com', 'job', '{financelab,ssei}', now(), NULL, NULL),
    ('old-utm-bbbbbbbbbbbbbbbb', '5555', 'Has Band', '9855555550', 'band@example.com', NULL, '{financelab,ssei}', now(), now(), now())`);
  before = (await query('SELECT * FROM signups ORDER BY id')).rows;
  await migrate({ quiet: true });
  await repos.admins.upsert({ username: 'kavya', name: 'Kavya', passwordHash: await bcrypt.hash('stall-password', 4) });
  await staff.post('/admin/api/login').set('X-Utsav-Admin', '1').send({ username: 'kavya', password: 'stall-password' });
  await staff.put('/admin/api/settings').set('X-Utsav-Admin', '1').send({ askPlan: true, showContest: true, phase: 'open', opensAt: '2020-01-01T00:00:00.000Z', askOtp: false });
});
test.after(() => pool.end());

test('existing sign-ups are untouched, and their UTM cells are blank', async () => {
  const after = (await query('SELECT * FROM signups ORDER BY id')).rows;
  assert.deepEqual(after.map(({ utm_source, utm_medium, utm_campaign, ...r }) => r), before, 'no other value changed');
  assert.ok(after.every((r) => r.utm_source === null && r.utm_medium === null && r.utm_campaign === null));
  const { people } = await csv();
  for (const code of ['4444', '5555']) {
    const p = people.find((x) => x.Code === code);
    assert.deepEqual([p['UTM source'], p['UTM medium'], p['UTM campaign']], ['', '', '']);
  }
  assert.equal(people.find((x) => x.Code === '5555').Status, 'Band given', 'their status is unchanged');
});

test('a new sign-up saves all three UTM values, and the Download list shows them', async () => {
  const p = person({ utm_source: 'instagram', utm_medium: 'story', utm_campaign: 'umang-2026' });
  assert.equal((await post(p)).status, 201);
  assert.deepEqual(await row(p.phone), { utm_source: 'instagram', utm_medium: 'story', utm_campaign: 'umang-2026' });
  const { head, people } = await csv();
  assert.deepEqual(head.slice(-3), ['UTM source', 'UTM medium', 'UTM campaign'], 'new columns at the end: nothing else moves');
  assert.deepEqual(head.slice(0, 11), ['Code', 'Name', 'Phone', 'Email', 'Future plans', 'Status', 'Signed up', 'Joined', 'Band given', 'Given by', 'Phone checked by OTP']);
  const me = people.find((x) => x.Phone === p.phone);
  assert.deepEqual([me['UTM source'], me['UTM medium'], me['UTM campaign']], ['instagram', 'story', 'umang-2026']);
  assert.ok(people.every((x) => Object.keys(x).length === head.length), 'every row has every column');
});

test('a link with only some UTM values, or none, saves blanks for the rest', async () => {
  const some = person({ utm_source: 'qr-standee' });
  const none = person();
  assert.equal((await post(some)).status, 201);
  assert.equal((await post(none)).status, 201);
  assert.deepEqual(await row(some.phone), { utm_source: 'qr-standee', utm_medium: null, utm_campaign: null });
  assert.deepEqual(await row(none.phone), { utm_source: null, utm_medium: null, utm_campaign: null });
});

test('signing up again keeps where they first came from', async () => {
  const first = person({ utm_source: 'instagram', utm_medium: 'bio', utm_campaign: 'first' });
  const a = await post(first);
  const b = await post({ ...first, utm_source: 'whatsapp', utm_medium: 'forward', utm_campaign: 'second' });
  assert.equal(b.status, 201);
  assert.equal(b.body.url, a.body.url, 'same sign-up, same page');
  assert.deepEqual(await row(first.phone), { utm_source: 'instagram', utm_medium: 'bio', utm_campaign: 'first' });
  assert.equal((await query('SELECT count(*)::int AS c FROM signups WHERE phone = $1', [first.phone])).rows[0].c, 1);
});

test('odd UTM values are cleaned, never stop a sign-up, and can\'t run as Excel formulas', async () => {
  const cases = [
    [{ utm_source: '  Instagram   Story ' }, 'Instagram Story'],
    [{ utm_source: '   ' }, null],
    [{ utm_source: '' }, null],
    [{ utm_source: 123 }, null],
    [{ utm_source: true }, null],
    [{ utm_source: ['a', 'b'] }, null],
    [{ utm_source: { $ne: 1 } }, null],
    [{ utm_source: null }, null],
    [{ utm_source: 'line\nbreak\ttab\u0000nul' }, 'linebreaktabnul'],
    [{ utm_source: 'zero\u200bwidth\u202eflip' }, 'zerowidthflip'],
    [{ utm_source: 'x'.repeat(500) }, 'x'.repeat(100)],
    [{ utm_source: '😀'.repeat(150) }, '😀'.repeat(100)],
    [{ utm_source: 'हिंदी अभियान' }, 'हिंदी अभियान'],
    [{ utm_source: "'; DROP TABLE signups; --" }, "'; DROP TABLE signups; --"],
    [{ utm_source: '<script>alert(1)</script>' }, '<script>alert(1)</script>']
  ];
  for (const [utm, want] of cases) {
    const p = person(utm);
    const r = await post(p);
    assert.equal(r.status, 201, `signs up with ${JSON.stringify(utm)}`);
    assert.equal((await row(p.phone)).utm_source, want, `saves ${JSON.stringify(utm)} as ${JSON.stringify(want)}`);
  }
  assert.ok((await query("SELECT to_regclass('signups') AS t")).rows[0].t, 'the table is still there');

  const f = person({ utm_source: '=HYPERLINK("http://evil")', utm_medium: '+1', utm_campaign: '@SUM(A1)' });
  await post(f);
  const me = (await csv()).people.find((x) => x.Phone === f.phone);
  assert.deepEqual([me['UTM source'], me['UTM medium'], me['UTM campaign']], ["'=HYPERLINK(\"http://evil\")", "'+1", "'@SUM(A1)"]);
  const raw = (await staff.get('/admin/export.csv')).text;
  assert.ok(!raw.includes('<script>alert(1)</script>') || raw.includes('"<script>alert(1)</script>"'), 'quoted like any other cell');
});

test('UTM values don\'t change how the rest of the form is checked', async () => {
  const bad = await post({ name: 'A', phone: '123', email: 'nope', utm_source: 'instagram' });
  assert.equal(bad.status, 422);
  assert.deepEqual(Object.keys(bad.body.errors).sort(), ['email', 'name', 'phone']);
  assert.equal((await query("SELECT count(*)::int AS c FROM signups WHERE utm_source = 'instagram' AND name = 'A'")).rows[0].c, 0);
  const { data } = check(signup, { ...person(), extra: 'ignored', utm_term: 'not-saved' });
  assert.equal(data.extra, undefined);
  assert.equal(data.utm_term, undefined, 'only source, medium and campaign are kept');
});

test('UTM values stay off the shared Google Sheet and out of public pages', async () => {
  const p = person({ utm_source: 'secret-partner', utm_medium: 'm', utm_campaign: 'c' });
  const r = await post(p);
  const token = r.body.url.split('/').pop();
  const sheet = await request(app).get('/api/sheet').set('Authorization', `Bearer ${'sheet-key-'.repeat(4)}`);
  assert.equal(sheet.status, 200);
  assert.ok(!JSON.stringify(sheet.body).includes('secret-partner'), 'the sheet feed is unchanged');
  assert.ok(!JSON.stringify((await request(app).get(`/api/pass/${token}`)).body).includes('secret-partner'));
  assert.equal((await request(app).get('/admin/export.csv')).status, 302, 'the Download list needs a staff login');
});

test('the sign-up page sends the UTM values from its link', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'umang-home.js'), 'utf8');
  assert.match(js, /new URLSearchParams\(location\.search\)/);
  assert.match(js, /\['utm_source', 'utm_medium', 'utm_campaign'\]/);
  assert.match(js, /Object\.assign\(body, UTM\)/);
});
