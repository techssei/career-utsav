'use strict';
// `npm run dev`: local database, a .env with fresh secrets, a demo admin and placeholder
// games, then the site. The server restarts itself whenever a file in src/ changes, so the
// pages and the server can never be on different versions. Development only.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');

const inUse = (port) => new Promise((resolve) => {
  const s = net.connect(port, 'localhost');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});

async function main() {
  const { pg, url } = await require('./local-pg')('pg', 5434);
  const stop = async (code) => {
    if (pg) await pg.stop().catch(() => {});
    process.exit(code);
  };
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) {
    fs.writeFileSync(envPath, fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8')
      .replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${url}`)
      .replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET=${crypto.randomBytes(32).toString('hex')}`));
  }
  process.env.DATABASE_URL = url; // never a remote database, whatever .env says
  process.env.DATABASE_SSL = 'false';

  const config = require('../config');
  if (await inUse(config.PORT)) {
    console.error(`\n  Port ${config.PORT} is taken: another copy of the site is still running.\n  Press Ctrl+C in the terminal where it runs, then try again.\n`);
    return stop(1);
  }
  await require('../db/migrate').migrate({ quiet: true });
  const repos = require('../repos');
  if (!(await repos.admins.byUsername('demo'))) {
    await repos.admins.upsert({ username: 'demo', name: 'Demo admin', passwordHash: await require('bcryptjs').hash('utsav-local-demo', 12) });
  }
  if (!(await repos.games.all()).length) {
    for (const n of [1, 2, 3]) {
      await repos.games.create({
        name: `Placeholder game ${n}`, description: 'Two short lines about the game go here. The team will send the real ones.',
        afterText: 'What this game says about the player goes here.', maxScore: n === 2 ? 50 : 100, position: n, active: true
      });
    }
  }
  await require('../db/pool').pool.end();
  console.log(`
  Page:         http://localhost:${config.PORT}
  Leaderboard:  http://localhost:${config.PORT}/leaderboard
  Admin:        http://localhost:${config.PORT}/admin   (demo / utsav-local-demo, this laptop only)
  Ctrl+C to stop.
`);
  const server = spawn(process.execPath, ['--watch-path=src', 'src/server.js'], { cwd: ROOT, stdio: 'inherit' });
  server.on('exit', (code) => stop(code || 0));
  process.on('SIGINT', () => server.kill());
  process.on('SIGTERM', () => server.kill());
}
main().catch((err) => { console.error(err); process.exit(1); });
