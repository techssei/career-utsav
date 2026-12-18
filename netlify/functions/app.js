'use strict';
// Netlify entry: the whole site runs as this one function (see netlify.toml). Static files in
// public/ are served by Netlify directly. On a cold start the database is brought up to date
// (migrations, then the six games), so a deploy needs no separate step.
process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.TRUST_PROXY = process.env.TRUST_PROXY || '1';
process.env.PG_POOL_MAX = process.env.PG_POOL_MAX || '3';
const url = process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL || '';
if (!process.env.DATABASE_SSL && /sslmode=require|neon\.tech/.test(url)) process.env.DATABASE_SSL = 'true';

const serverless = require('serverless-http');
const { createApp } = require('../../src/app');
const { migrate } = require('../../src/db/migrate');

let ready = null;
const prepare = () => {
  ready = ready || (async () => {
    await migrate({ quiet: true });
    await require('../../src/games').seed();
  })().catch((e) => { ready = null; throw e; }); // try again on the next request
  return ready;
};
const run = serverless(createApp());

exports.handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false;
  // Requests arrive rewritten to /.netlify/functions/app/...; the app wants the real path.
  const prefix = '/.netlify/functions/app';
  if (event.path && event.path.startsWith(prefix)) event.path = event.path.slice(prefix.length) || '/';
  if (event.rawUrl) {
    try { event.path = new URL(event.rawUrl).pathname; } catch { /* keep event.path */ }
  }
  try {
    await prepare();
  } catch (e) {
    console.error('database setup failed:', e.message);
    if (event.path !== '/healthz') {
      return { statusCode: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: 'The site is starting up. Try again in a minute.' };
    }
  }
  return run(event, context);
};
