'use strict';
// Google Tag Manager and the Meta pixel: the website's containers, on the public pages only, sending nothing personal.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { pool, query } = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { createApp } = require('../src/app');
const repos = require('../src/repos');

const JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tracking.js'), 'utf8');
const app = createApp();
const csp = (r) => Object.fromEntries(r.headers['content-security-policy'].split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

test.before(async () => {
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate({ quiet: true });
  await repos.admins.upsert({ username: 'kavya', name: 'Kavya', passwordHash: await bcrypt.hash('stall-password', 4) });
});
test.after(() => pool.end());

/** Runs tracking.js in a pretend browser and returns what it did. */
function run() {
  const added = [];
  const calls = [];
  const fakeScript = { parentNode: { insertBefore: (el) => added.push(el.src) } };
  const window = { setTimeout: (fn) => fn() };
  window.window = window;
  window.document = { createElement: () => ({}), getElementsByTagName: () => [fakeScript] };
  vm.runInNewContext(JS, window);
  const real = window.fbq;
  window.fbq = (...a) => { calls.push(a); return real(...a); };
  return { window, added, calls, queue: real.queue };
}

test('the same GTM container and Meta pixel as www.ssei.co.in', () => {
  const { window, added, queue } = run();
  assert.deepEqual(added, ['https://www.googletagmanager.com/gtm.js?id=GTM-P26SHGQD', 'https://connect.facebook.net/en_US/fbevents.js']);
  assert.equal(window.dataLayer[0].event, 'gtm.js');
  assert.deepEqual(JSON.parse(JSON.stringify(queue.map((a) => [...a]))), [['init', '287813412088267'], ['track', 'PageView']]);
});

test('a sign-up is sent as a lead, with nothing personal', async () => {
  const { window, calls } = run();
  await window.utsavTrack.lead();
  assert.deepEqual(JSON.parse(JSON.stringify(window.dataLayer.at(-1))), { event: 'generate_lead', event_category: 'umang_signup', event_label: 'Umang 2026' });
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['track', 'Lead', { content_name: 'Umang 2026' }]);
  assert.ok(!/phone|email|name\s*:|mobile/i.test(JSON.stringify([window.dataLayer, calls])), 'no personal details');
  window.fbq = () => { throw new Error('blocked by an ad blocker'); };
  await window.utsavTrack.lead(); // must not throw: tracking never stops a sign-up
});

test('the public pages load the tracking, with a policy that lets it run', async () => {
  const r = await request(app).post('/api/register').send({ name: 'Riya Sen', phone: '9811100000', email: 'riya@example.com', plan: 'mba' });
  for (const url of ['/', r.body.url]) {
    const page = await request(app).get(url);
    assert.equal(page.status, 200);
    assert.match(page.text, /<script src="\/static\/js\/tracking\.js"><\/script>\s*<\/head>/, `${url}: in the head`);
    assert.match(page.text, /googletagmanager\.com\/ns\.html\?id=GTM-P26SHGQD/, `${url}: GTM noscript`);
    const p = csp(page);
    // The GTM container's own tags (Google Ads, Bing, LinkedIn, custom HTML) come from many https hosts.
    assert.deepEqual(p['script-src'], ["'self'", "'unsafe-inline'", 'https:'], `${url}: GTM tags can run`);
    assert.deepEqual(p['img-src'], ["'self'", 'data:', 'https:']);
    assert.deepEqual(p['connect-src'], ["'self'", 'https:']);
    assert.deepEqual(p['frame-src'], ['https:']);
    assert.ok(!p['script-src'].includes("'unsafe-eval'") && !p['script-src'].includes('http:'), 'no eval, nothing over plain http');
    assert.deepEqual(p['frame-ancestors'], ["'none'"], 'still can\'t be framed');
    assert.deepEqual(p['form-action'], ["'self'"]);
    assert.deepEqual(p['object-src'], ["'none'"]);
  }
  const js = await request(app).get('/static/js/tracking.js');
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /javascript/);
});

test('the admin has no tracking and keeps the strict policy', async () => {
  const staff = request.agent(app);
  await staff.post('/admin/api/login').set('X-Utsav-Admin', '1').send({ username: 'kavya', password: 'stall-password' });
  for (const page of [await request(app).get('/admin/login'), await staff.get('/admin')]) {
    assert.equal(page.status, 200);
    assert.ok(!page.text.includes('tracking.js') && !page.text.includes('GTM-'), 'no tracking on staff pages');
    const p = csp(page);
    assert.deepEqual(p['script-src'], ["'self'"]);
    assert.deepEqual(p['connect-src'], ["'self'"]);
    assert.equal(p['frame-src'], undefined);
  }
  assert.deepEqual(csp(await request(app).get('/api/pass/nope'))['script-src'], ["'self'"], 'API answers too');
});

test('the sign-up page reports the lead before moving on', () => {
  const home = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'umang-home.js'), 'utf8');
  assert.match(home, /if \(window\.utsavTrack\) await window\.utsavTrack\.lead\(\);\s*\/\/[^\n]*\n\s*location\.href = r\.data\.url/);
});
