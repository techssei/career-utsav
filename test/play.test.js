'use strict';
// The six games at /play, over HTTP against a real Postgres: a phone game, a challenge between
// two friends, a table score from the host console, and the board they all feed.
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { pool, query } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const G = require('../src/games');

let app;
const PIN = 'test-pin-42';
const people = [];
async function join(name, n) {
  const r = await request(app).post('/play/api/register')
    .send({ name, mobile: `97${String(n).padStart(8, '0')}`, email: `g${n}@example.com`, stream: 'Commerce', consent: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = { name, token: r.body.token, code: r.body.me.player.code };
  people.push(p);
  return p;
}
const as = (p, method, url, body) => request(app)[method](`/play/api/${url}`).set('Cookie', `utsav_pass=${p.token}`).send(body);
const host = (method, url, body) => request(app)[method](`/play/api/host/${url}`).set('x-host-pin', PIN).send(body);

/** Plays a match to the end, answering every question with `pick`. Moves the clock past the
 *  waits instead of sleeping. */
async function finish(p, id, pick) {
  for (let i = 0; i < 300; i++) {
    const v = (await as(p, 'get', `match/${id}`)).body;
    assert.ok(v.phase, JSON.stringify(v));
    if (v.phase === 'done') return v;
    if (v.phase === 'ask' && !v.you.answered) {
      await as(p, 'post', `match/${id}/answer`, { q: v.qIndex, choice: v.q.kind === 'slider' ? v.q.min : pick });
    } else if (v.phase === 'reveal' && !v.reveal.iAmReady) await as(p, 'post', `match/${id}/ready`);
    else if (v.phase === 'bonus' && !v.bonus.youIn) await as(p, 'post', `match/${id}/answer`, { q: -1, choice: 1 });
    else await query("UPDATE matches SET state = jsonb_set(jsonb_set(jsonb_set(state, '{phaseAt}', '0'), '{deadline}', '0'), '{revealAt}', '0') WHERE id = $1", [id]);
  }
  throw new Error('the match never finished');
}

test.before(async () => {
  process.env.HOST_PIN = PIN;
  require('../src/config').HOST_PIN = PIN;
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate({ quiet: true });
  await G.seed();
  app = require('../src/app').createApp();
});
test.after(() => pool.end());

test('the six games are on offer, and the pages load', async () => {
  const cfg = (await request(app).get('/play/api/config')).body;
  assert.deepEqual(cfg.games.map((g) => g.id), ['brands', 'crisis', 'prices', 'wild', 'emoji', 'rocket']);
  assert.equal((await request(app).get('/play')).status, 301);
  for (const page of ['/play/', '/play/tv', '/play/host', '/play/app.js']) assert.equal((await request(app).get(page)).status, 200, page);
});

test('a phone game counts once, and the score is the average', async () => {
  const p = await join('Asha Nair', 1);
  const m = await as(p, 'post', 'match/create', { game: 'crisis', mode: 'solo' });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  const v = await finish(p, m.body.id, 0);
  assert.equal(v.final.recorded, true);
  assert.equal(v.final.rank, 1);
  assert.equal((await as(p, 'post', 'match/create', { game: 'crisis', mode: 'solo' })).status, 409, 'each game counts once');
  const me = (await as(p, 'get', 'me')).body;
  assert.equal(me.total, v.final.you.score);
  assert.deepEqual(Object.keys(me.best), ['crisis']);
  assert.equal(me.results[0].mode, 'online');
});

test('two friends play the same questions, and each gets a result', async () => {
  const [a, b] = [await join('Bilal Khan', 2), await join('Chitra Rao', 3)];
  const m = (await as(a, 'post', 'match/create', { game: 'emoji', mode: 'h2h' })).body;
  assert.match(m.matchCode, /^\d{4}$/);
  const j = await as(b, 'post', 'match/join', { code: m.matchCode });
  assert.equal(j.body.id, m.id);
  const [va, vb] = await Promise.all([finish(a, m.id, 0), finish(b, m.id, 1)]);
  assert.equal(va.final.opp.name, 'Chitra R.', 'only the first name and an initial');
  assert.equal(va.opp.code, undefined, 'the other player\'s id stays on the server');
  const results = [va.final.result, vb.final.result].sort();
  assert.ok(['lost,won', 'tie,tie'].includes(results.join(',')), results.join(','));
  const plays = (await query("SELECT mode, result, opponent_id FROM plays WHERE match_id = $1", [m.id])).rows;
  assert.equal(plays.length, 2);
  assert.ok(plays.every((y) => y.mode === 'phone' && y.opponent_id));
});

test('the host console needs its PIN, scores the table once per game, and the board follows', async () => {
  assert.equal((await request(app).get('/play/api/host/overview').set('x-host-pin', 'wrong')).status, 401);
  const [a, b] = people.slice(1, 3);
  const r = await host('post', 'score', { game: 'brands', entries: [{ code: a.code, score: 90 }, { code: b.code, score: 40 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.saved.map((s) => s.result), ['won', 'lost']);
  assert.equal((await host('post', 'score', { game: 'brands', entries: [{ code: a.code, score: 10 }] })).status, 409);
  assert.equal((await host('post', 'score', { game: 'crisis', entries: [{ code: a.code, score: 10 }] })).status, 400, 'no table version');

  const ov = (await host('get', 'overview')).body;
  assert.equal(ov.stats.perGame.brands.offline, 2);
  const brands = ov.recent.find((x) => x.code === a.code && x.game === 'brands');
  assert.equal((await host('post', 'void', { id: brands.id })).status, 200);
  assert.equal((await host('post', 'score', { game: 'brands', entries: [{ code: a.code, score: 70 }] })).status, 200, 'a removed score can be entered again');

  const board = (await request(app).get('/play/api/leaderboard')).body;
  assert.ok(!JSON.stringify(board).includes('Khan'), 'no surnames on the board');
  const tv = (await request(app).get('/play/api/tv')).body;
  assert.equal(tv.top.length, 3);
  const stream = await request(app).get('/play/api/tv/stream');
  assert.match(stream.text, /^retry: \d+\ndata: \{/);
  const csv = await host('get', 'export?type=scores');
  assert.match(csv.text, /Brands in Disguise,Table,70/);
});

test('a game counts once its first question is shown, so answers cannot be farmed by quitting', async () => {
  const p = await join('Farah Khan', 31);
  const game = G.CFG.games.find((g) => g.modes.includes('online')).id;
  const id = (await as(p, 'post', 'match/create', { game, mode: 'solo' })).body.id;
  await query("UPDATE matches SET state = jsonb_set(state, '{phaseAt}', '0') WHERE id = $1", [id]); // skip the countdown
  assert.equal((await as(p, 'get', `match/${id}`)).body.phase, 'ask');
  assert.equal((await as(p, 'post', `match/${id}/quit`)).status, 200);
  const me = (await as(p, 'get', 'me')).body;
  assert.equal(me.best[game], 0, 'recorded as played, with 0');
  assert.equal((await as(p, 'post', 'match/create', { game, mode: 'solo' })).status, 409);
});

test('a results link (the private token) shows results but cannot be used to play', async () => {
  const p = await join('Gita Rao', 32);
  assert.equal((await request(app).get('/play/api/me').set('Authorization', `Bearer ${p.token}`)).status, 401);
  assert.equal((await request(app).get(`/p/${p.token}`)).status, 200);
});

test('a table score for two players is saved for both or for neither', async () => {
  const game = G.CFG.games.find((g) => g.modes.includes('offline')).id;
  const a = await join('Hari Menon', 33);
  const b = await join('Isha Paul', 34);
  assert.equal((await host('post', 'score', { game, entries: [{ code: b.code, score: 50 }] })).status, 200);
  assert.equal((await host('post', 'score', { game, entries: [{ code: a.code, score: 70 }, { code: b.code, score: 40 }] })).status, 409);
  assert.equal((await as(a, 'get', 'me')).body.best[game], undefined, 'nothing saved for the first player either');
});

test('bad numbers in a request get a clear answer, not a server error', async () => {
  assert.equal((await request(app).get('/play/api/leaderboard?limit=-1')).status, 200);
  assert.equal((await request(app).get('/play/api/leaderboard?limit=1.5')).status, 200);
  assert.equal((await host('post', 'void', { id: 99999999999 })).status, 404);
});

test('staff logins can come from ADMIN_USERS (hashes only), and sign in to /admin', async () => {
  const bcrypt = require('bcryptjs');
  const users = require('../src/lib/admin-users');
  await users.load(`kavya|Kavya R|${bcrypt.hashSync('a-long-test-password', 4)}`);
  assert.throws(() => users.parse('kavya|Kavya|not-a-hash'), /ADMIN_USERS/);
  const login = (password) => request(app).post('/admin/api/login').set('X-Utsav-Admin', '1').send({ username: 'Kavya', password });
  assert.equal((await login('wrong-password-here')).status, 401);
  assert.equal((await login('a-long-test-password')).status, 200);
});
