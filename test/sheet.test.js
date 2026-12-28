'use strict';
// The site's feed and the script in the Google Sheet, run together against a stand-in sheet.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const request = require('supertest');
const { pool, query } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { createApp } = require('../src/app');
const config = require('../src/config');
const repos = require('../src/repos');

// Just enough of a Google sheet: refuses writes outside its edges, as the real one does.
class Sheet {
  constructor() { this.cells = []; this.rows = 5; this.cols = 8; this.writes = 0; }
  getMaxRows() { return this.rows; }
  getMaxColumns() { return this.cols; }
  insertRowsAfter(_at, n) { this.rows += n; }
  insertColumnsAfter(_at, n) { this.cols += n; }
  setFrozenRows() {}
  filled() { const out = []; this.cells.forEach((r, y) => (r || []).forEach((v, x) => { if (v !== '' && v !== undefined) out.push([y + 1, x + 1]); })); return out; }
  getLastRow() { return Math.max(0, ...this.filled().map((c) => c[0])); }
  getLastColumn() { return Math.max(0, ...this.filled().map((c) => c[1])); }
  getRange(row, col, h, w) {
    assert.ok(h > 0 && w > 0 && row + h - 1 <= this.rows && col + w - 1 <= this.cols, 'outside the sheet');
    const range = {
      getValues: () => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (__, x) => this.cells[row - 1 + y]?.[col - 1 + x] ?? '')),
      setValues: (v) => {
        assert.ok(v.length === h && v.every((r) => r.length === w), 'wrong shape');
        this.writes += 1;
        v.forEach((r, y) => r.forEach((x, n) => { (this.cells[row - 1 + y] ||= [])[col - 1 + n] = typeof x === 'string' ? x.replace(/^'/, '') : x; }));
        return range;
      },
      setNumberFormat: () => range, setFontWeight: () => range
    };
    return range;
  }
  table() {
    const [head, ...rest] = this.cells;
    return rest.filter(Boolean).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
}

const tabs = {};
let app;
let feed;
let script;
const read = (key) => request(app).get('/api/sheet').set('Authorization', `Bearer ${key}`);
const sync = async () => { feed = await read(config.SHEET_KEY); script.sync(); };
// The career fair is over, so its rows are written straight into its tables.
const one = async (sql, params) => (await query(sql, params)).rows[0];
const join = (name, n) => one(`INSERT INTO players (token, code, name, phone, email, role) VALUES ($1, $2, $3, $4, $5, 'student') RETURNING *`,
  [`token-${n}`, String(1000 + n), name, `98${String(n).padStart(8, '0')}`, `p${n}@example.com`]);
const row = (name) => tabs.Players.table().find((r) => r.Name === name);

test.before(async () => {
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate({ quiet: true });
  app = createApp();
  const context = {
    Date, // so dates made by the script are recognised here
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    // The site address is a script property; the key is the connecting person's user property.
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => ({ SITE: 'https://utsav.example' })[k], setProperty() {}, deleteProperty() {} }),
      getUserProperties: () => ({ getProperty: (k) => ({ KEY: 'k' })[k], setProperty() {}, deleteProperty() {} })
    },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => feed.status, getContentText: () => feed.text }) },
    SpreadsheetApp: { flush() {}, getActive: () => ({ getSheetByName: (n) => tabs[n], insertSheet: (n) => (tabs[n] = new Sheet()) }) }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'google-sheet', 'Code.gs'), 'utf8'), context);
  script = context;
});
test.after(() => pool.end());

test('the feed needs the right key', async () => {
  assert.equal((await request(app).get('/api/sheet')).status, 401);
  assert.equal((await read('wrong')).status, 401);
  const saved = config.SHEET_KEY;
  config.SHEET_KEY = '';
  assert.equal((await read('')).status, 401, 'no key set must not mean open to all');
  config.SHEET_KEY = saved;
  feed = { status: 401, text: '' };
  assert.throws(() => script.sync(), /sheet key/);
});

test('players and scores reach the sheet, and automation columns stay with their row', async () => {
  const staff = await repos.admins.upsert({ username: 'kavya', name: 'Kavya', passwordHash: 'x' });
  const game = await one("INSERT INTO games (name, max_score) VALUES ('Stack it', 50) RETURNING id");
  const [asha, dev] = [await join('Asha', 1), await join('=1+1', 2)];
  for (let n = 3; n < 9; n++) await join(`P${n}`, n); // more than the blank sheet has room for
  await sync();
  assert.equal(tabs.Players.table().length, 8);
  assert.equal(row('Asha').Status, 'Not played yet');
  assert.equal(row('Asha').Phone, '9800000001');
  assert.equal(row('Asha')['Results page'], `https://utsav.example/p/${asha.token}`);
  assert.ok(row('Asha').Registered instanceof Date);

  const before = tabs.Players.writes;
  await sync();
  assert.equal(tabs.Players.writes, before, 'nothing changed, so nothing is written');

  // The team inserts a column in the middle, fills it further down than the data, and sorts.
  const p = tabs.Players;
  p.cols += 1; p.rows = 40;
  for (let y = 0; y < 30; y++) (p.cells[y] ||= Array(p.cols - 1).fill('')).splice(3, 0, y ? false : 'Email sent');
  p.cells.find((r) => r[1] === 'Asha')[3] = 'sent to Asha';
  p.cells = [p.cells[0], ...p.cells.slice(1, 9).reverse(), ...p.cells.slice(9)];

  const score = (player, n) => one('INSERT INTO plays (request_id, player_id, game_id, score, points, recorded_by) VALUES ($1, $2, $3, $4::numeric, $4::numeric * 2, $5) RETURNING id',
    [crypto.randomUUID(), player.id, game.id, n, staff.id]);
  await score(asha, 40);
  const wrong = await score(dev, 50);
  await join('Late', 99);
  await sync();
  assert.deepEqual([row('Asha')['Email sent'], row('Asha').Status, row('Asha').Average, row('Asha')['Games played'], row('Asha').Rank], ['sent to Asha', 'Played', 80, 1, 2]);
  assert.equal(row('=1+1').Rank, 1);
  assert.equal(p.cells.findIndex((r) => r[1] === 'Late'), 9, 'follows straight on, not below the checkboxes');
  assert.equal(p.table().filter((r) => r.ID).length, 9, 'no duplicates');

  await query('UPDATE plays SET voided_at = now() WHERE id = $1', [wrong.id]);
  await query('UPDATE players SET removed_at = now() WHERE id = $1', [dev.id]);
  await sync();
  assert.equal(row('=1+1').Status, 'Removed');
  assert.equal(row('Asha').Rank, 1);
  assert.deepEqual(tabs.Scores.table().map((r) => [r.Name, r.Score, r['Out of'], r.Points, r.Where, r['Entered by'], r.Status]),
    [['Asha', 40, 50, 80, 'Table', 'Kavya', 'Counted'], ['=1+1', 50, 50, 100, 'Table', 'Kavya', 'Removed']]);
  assert.ok((await query('SELECT sheet_read_at FROM settings')).rows[0].sheet_read_at, 'the host console can see when the Sheet last read'); 
});

test('Umang sign-ups reach their own tab and stay up to date', async () => {
  const signUp = (name, n, plan) => one('INSERT INTO signups (token, code, name, phone, email, plan) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
    [`umang-token-${n}`, String(7000 + n), name, `97${String(n).padStart(8, '0')}`, `u${n}@example.com`, plan]);
  const [riya, sam] = [await signUp('Riya', 1, 'certification'), await signUp('=1+1', 2, null)];
  for (let n = 3; n < 9; n++) await signUp(`U${n}`, n, 'mba');
  const find = (name) => tabs.Umang.table().find((r) => r.Name === name);
  const players = tabs.Players.writes;
  await sync();
  assert.equal(tabs.Umang.table().length, 8);
  assert.equal(tabs.Players.writes, players, 'the career fair tabs are not touched');
  assert.deepEqual([find('Riya').Phone, find('Riya')['Future plans'], find('Riya').Status, find('Riya')['Phone checked by OTP'], find('Riya').Joined],
    ['9700000001', 'Professional certification', 'Not finished', 'No', '']);
  assert.ok(find('Riya')['Signed up'] instanceof Date);
  assert.ok(find('=1+1'), 'a name that looks like a formula stays text');

  // A column of their own, then a change on the site.
  const u = tabs.Umang;
  u.cols += 1;
  u.cells.forEach((r, y) => r.splice(1, 0, y ? '' : 'Called'));
  u.cells.find((r) => r[0] === 'Riya')[1] = 'yes';
  const staff = await one("SELECT id FROM admins WHERE username = 'kavya'");
  await query('UPDATE signups SET joined_at = now(), confirmed_at = now(), confirmed_by = $2, phone_verified_at = now() WHERE id = $1', [riya.id, staff.id]);
  await query('UPDATE signups SET removed_at = now() WHERE id = $1', [sam.id]);
  await sync();
  assert.deepEqual([find('Riya').Called, find('Riya').Status, find('Riya')['Given by'], find('Riya')['Phone checked by OTP']], ['yes', 'Band given', 'Kavya', 'Yes']);
  assert.ok(find('Riya')['Band given'] instanceof Date);
  assert.equal(find('=1+1').Status, 'Removed');
  const writes = u.writes;
  await sync();
  assert.equal(u.writes, writes, 'nothing changed, so nothing is written');
  assert.equal(u.table().length, 8, 'no duplicates');

  // The new script against the site as it was before this tab existed.
  const { umang, ...old } = JSON.parse(feed.text);
  feed = { status: 200, text: JSON.stringify(old) };
  script.sync();
  assert.equal(u.writes, writes);
});
