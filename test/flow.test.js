'use strict';
// End-to-end over HTTP against a real Postgres (see src/scripts/test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { pool, query } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { createApp } = require('../src/app');
const repos = require('../src/repos');
const { phone } = require('../src/lib/validate');
const { publicName } = require('../src/lib/http');

let app;
let staff;
let game;
const person = (over = {}) => ({ name: 'Aarav Shah', phone: '98765 43210', email: 'Aarav@Example.com', role: 'student', ...over });
const register = async (over) => {
  const r = await request(app).post('/api/register').send(person(over));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return repos.players.byToken(r.body.url.split('/').pop());
};
const admin = (method, url, body) => staff[method](`/admin/api${url}`).set('X-Utsav-Admin', '1').send(body);
const play = (p, score, over = {}) => admin('post', '/plays', { requestId: crypto.randomUUID(), playerId: p.id, gameId: game.id, score, ...over });

test.before(async () => {
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate({ quiet: true });
  await repos.admins.upsert({ username: 'kavya', name: 'Kavya', passwordHash: await bcrypt.hash('stall-password', 4) });
  app = createApp();
  staff = request.agent(app);
  assert.equal((await admin('post', '/login', { username: 'Kavya', password: 'stall-password' })).status, 200);
  assert.equal((await admin('post', '/games', { name: 'Stack it', description: 'd', afterText: 'Secret course', maxScore: 50, position: 1, active: true })).status, 200);
  [game] = await repos.games.all();
});
test.after(() => pool.end());

test('phone numbers: keeps real numbers that start with 91', () => {
  assert.equal(phone('9196396396'), '9196396396');
  assert.equal(phone('+91 98765-43210'), '9876543210');
  assert.equal(phone('098765 43210'), '9876543210');
  assert.equal(phone('12345'), null);
  assert.equal(phone('5876543210'), null);
});

test('public names hide the surname', () => {
  assert.equal(publicName('Aarav Kumar Shah'), 'Aarav S.');
  assert.equal(publicName('Aarav'), 'Aarav');
});

test('bad details are explained field by field', async () => {
  const r = await request(app).post('/api/register').send({ name: ' ', phone: '123', email: 'nope' });
  assert.equal(r.status, 422);
  assert.deepEqual(Object.keys(r.body.errors).sort(), ['email', 'name', 'phone', 'role']);
});

test('filling the form twice returns the same code; a parent on the same phone gets another', async () => {
  const a = await register();
  const b = await register({ name: 'aarav  shah', phone: '+919876543210' });
  const parent = await register({ name: 'Meera Shah', role: 'parent' });
  assert.match(a.code, /^\d{4}$/);
  assert.equal(b.id, a.id);
  assert.notEqual(parent.code, a.code);
});

test('100 people registering at once all get different codes', async () => {
  const all = await Promise.all(Array.from({ length: 100 }, (_, i) => register({ name: `Rush ${i}`, email: `rush${i}@example.com` })));
  assert.equal(new Set(all.map((p) => p.code)).size, 100);
});

test('a live screen polling during a rush misses nobody', async () => {
  const seen = new Set();
  let rev = (await admin('get', '/changes')).body.rev;
  let done = false;
  const poll = async () => {
    const r = await admin('get', `/changes?rev=${rev}`);
    if (r.status === 200) { r.body.players.forEach((p) => seen.add(p.id)); rev = r.body.rev; }
  };
  const poller = (async () => { while (!done) await poll(); })();
  const made = await Promise.all(Array.from({ length: 60 }, (_, i) => register({ name: `Live ${i}`, email: `live${i}@example.com` })));
  done = true;
  await poller;
  await poll();
  for (const p of made) assert.ok(seen.has(p.id), `missed player ${p.id}`);
  assert.equal((await admin('get', `/changes?rev=${rev}`)).status, 204);
});

test('score reaches the phone, unlocks courses, and ranks by the average of the games played', async () => {
  const p = await register({ name: 'Zoya Khan', email: 'zoya@example.com' });
  const rival = await register({ name: 'Rival One', email: 'rival@example.com' });
  const before = (await request(app).get(`/api/pass/${p.token}`)).body;
  assert.equal(before.courses, null);
  assert.equal(JSON.stringify(before).includes('Secret course'), false, 'the course link must not leak before playing');

  assert.equal((await play(p, 40)).status, 201); // 80 points
  assert.equal((await play(rival, 45)).status, 201); // 90 points
  const again = await play(p, 10);
  assert.equal(again.status, 409, 'each game counts once');
  assert.match(again.body.error, /already has a score/);
  const after = (await request(app).get(`/api/pass/${p.token}?rev=${before.rev}`)).body;
  assert.equal(after.plays.length, 1);
  assert.equal(after.rank, 2);
  assert.equal(after.courses.items.length, 5);
  assert.deepEqual(after.leaders[1], { id: p.id, rank: 2, name: 'Zoya K.', points: 80, you: true });

  // A second game: the score is the plain average, so a 60 pulls Zoya down to 70.
  const other = await repos.games.create({ name: 'Second', description: '', afterText: '', maxScore: 100, position: 2, active: true });
  assert.equal((await play(p, 60, { gameId: other.id })).status, 201);
  const mine = await repos.leaderboard.forPlayer(p.id);
  assert.deepEqual([mine.points, mine.games], [70, 2]);

  const pub = JSON.stringify((await request(app).get('/api/leaderboard')).body);
  assert.ok(!pub.includes('Khan') && !pub.includes('@'), 'no private details on the public board');
});

test('ties go to whoever scored first', async () => {
  const a = await register({ name: 'Tie First', email: 't1@example.com' });
  const b = await register({ name: 'Tie Second', email: 't2@example.com' });
  await play(a, 48);
  await play(b, 48);
  assert.ok((await repos.leaderboard.forPlayer(a.id)).rank < (await repos.leaderboard.forPlayer(b.id)).rank);
});

test('retrying a save counts once; a score above the maximum is refused', async () => {
  const p = await register({ name: 'Retry', email: 'retry@example.com' });
  const requestId = crypto.randomUUID();
  assert.equal((await play(p, 20, { requestId })).status, 201);
  assert.equal((await play(p, 20, { requestId })).status, 200);
  assert.equal((await play(p, 30, { requestId })).status, 409);
  assert.equal((await play(p, 51)).status, 409);
  assert.equal((await repos.plays.forPlayer(p.id)).length, 1);
});

test('deleting a score or a player takes them off the board and out of the feed', async () => {
  const p = await register({ name: 'Oops', email: 'oops@example.com' });
  await play(p, 50);
  const feed = (await admin('get', '/changes')).body;
  await admin('delete', `/plays/${feed.players.find((x) => x.id === p.id).plays[0].id}`);
  assert.equal(await repos.leaderboard.forPlayer(p.id), null);
  await play(p, 50);
  await admin('delete', `/players/${p.id}`);
  assert.equal(await repos.leaderboard.forPlayer(p.id), null);
  const next = (await admin('get', `/changes?rev=${feed.rev}`)).body;
  assert.equal(next.players.find((x) => x.id === p.id).removed, true);
  assert.equal((await request(app).get(`/p/${p.token}`)).status, 404);
});

test('a game\'s maximum is locked once it has scores; its text is not', async () => {
  const g = { name: 'Stack it', description: 'new', afterText: 'Secret course', position: 1, active: true };
  assert.equal((await admin('put', `/games/${game.id}`, { ...g, maxScore: 60 })).status, 409);
  assert.equal((await admin('put', `/games/${game.id}`, { ...g, maxScore: 50 })).status, 200);
});

test('the player code comes with the pass, and the pass links to the games', async () => {
  const p = await register({ name: 'Picker', email: 'pick@example.com' });
  assert.equal((await request(app).get(`/api/pass/${p.token}`)).body.code, p.code);
  const page = (await request(app).get(`/p/${p.token}`)).text;
  assert.ok(page.includes('href="/play/"'));
  assert.equal((await query('SELECT consent FROM players WHERE id = $1', [p.id])).rows[0].consent, true);
});

test('staff area needs a login, and changes need the admin header', async () => {
  assert.equal((await request(app).get('/admin')).headers.location, '/admin/login');
  for (const url of ['/admin/api/changes', '/admin/export.csv']) assert.notEqual((await request(app).get(url)).status, 200);
  assert.equal((await request(app).post('/admin/api/plays').set('X-Utsav-Admin', '1').send({})).status, 401);
  assert.equal((await staff.post('/admin/api/games').send({ name: 'x', maxScore: 1 })).status, 403);
  assert.equal((await request(app).post('/admin/api/login').set('X-Utsav-Admin', '1').send({ username: 'kavya', password: 'wrong' })).status, 401);
});

test('names can\'t inject HTML or spreadsheet formulas, and pages stay out of search', async () => {
  const p = await register({ name: '=1+1"><script>x</script>', email: 'inject@example.com' });
  const page = await request(app).get(`/p/${p.token}`);
  assert.ok(!page.text.includes('<script>x'));
  assert.equal(page.headers['x-robots-tag'], 'noindex, nofollow');
  const csv = await staff.get('/admin/export.csv');
  assert.ok(csv.text.includes('"\'=1+1""><script>'));
});
