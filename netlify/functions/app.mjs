// Netlify entry: the whole site runs as this one function (see netlify.toml). Static files in
// public/ are served by Netlify directly. On a cold start the database is brought up to date
// (migrations, then the six games), so a deploy needs no separate step.
//
// This is a modern (v2) function: only these receive NETLIFY_DB_URL from Netlify Database at
// run time, and Netlify gives out production database credentials no other way. The Express app
// is unchanged: each Request is turned into the event serverless-http expects, and back.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const serverless = require('serverless-http');
const PREFIX = '/.netlify/functions/app';

let app = null;
let ready = null;

// Loaded on the first request, not at import: Netlify sets NETLIFY_DB_URL per invocation, and
// src/config.js reads the environment once, when it is first required.
function load() {
  if (app) return app;
  process.env.NODE_ENV = process.env.NODE_ENV || 'production';
  process.env.TRUST_PROXY = process.env.TRUST_PROXY || '1';
  process.env.PG_POOL_MAX = process.env.PG_POOL_MAX || '3';
  // The Netlify Database URL ends in sslmode=require, which node-postgres treats as verify-full,
  // so the certificate is checked. DATABASE_SSL=true (no verification) is only for a URL without it.
  app = serverless(require('../../src/app').createApp(), {
    binary: ['image/*', 'font/*', 'audio/*', 'video/*', 'application/octet-stream', 'application/pdf', 'application/zip']
  });
  return app;
}

function prepare() {
  ready = ready || (async () => {
    await require('../../src/db/migrate').migrate({ quiet: true });
    await require('../../src/games').seed();
    await require('../../src/lib/admin-users').load(); // staff logins from ADMIN_USERS, if set
  })().catch((e) => { ready = null; throw e; }); // try again on the next request
  return ready;
}

export default async (req, context) => {
  const url = new URL(req.url);
  // Rewritten requests can arrive as /.netlify/functions/app/...; the app wants the real path.
  let path = url.pathname;
  if (path === PREFIX || path.startsWith(`${PREFIX}/`)) path = path.slice(PREFIX.length) || '/';

  let run;
  try {
    run = load();
    await prepare();
  } catch (e) {
    console.error('site setup failed:', e.message);
    return new Response('The site is starting up. Try again in a minute.', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '30', 'Cache-Control': 'no-store' }
    });
  }

  const query = {};
  for (const [k, v] of url.searchParams) (query[k] = query[k] || []).push(v);
  const headers = Object.fromEntries(req.headers);
  // The visitor's address as Netlify saw it, so rate limits apply per visitor (TRUST_PROXY=1).
  const ip = context.ip || headers['x-nf-client-connection-ip'] || '127.0.0.1';
  headers['x-forwarded-for'] = ip;
  headers['x-forwarded-proto'] = url.protocol.replace(':', '');
  const body = req.body ? Buffer.from(await req.arrayBuffer()) : Buffer.alloc(0);

  const out = await run({
    httpMethod: req.method,
    path,
    headers,
    multiValueQueryStringParameters: query,
    body: body.toString('base64'),
    isBase64Encoded: true,
    requestContext: { identity: { sourceIp: ip } }
  }, {});

  const res = new Headers();
  for (const [k, v] of Object.entries(out.headers || {})) res.set(k, String(v));
  for (const [k, vs] of Object.entries(out.multiValueHeaders || {})) {
    res.delete(k);
    for (const v of vs) res.append(k, String(v));
  }
  const status = out.statusCode;
  const noBody = req.method === 'HEAD' || status === 204 || status === 304;
  return new Response(noBody ? null : Buffer.from(out.body || '', out.isBase64Encoded ? 'base64' : 'utf8'), { status, headers: res });
};
