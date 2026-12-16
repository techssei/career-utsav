'use strict';
// Add a staff login, or reset its password:  npm run admin:create -- kavya "Kavya"
// The password is prompted for (or read from ADMIN_PASSWORD), never taken from the command line.
const readline = require('readline/promises');
const bcrypt = require('bcryptjs');
const repos = require('../repos');
const { pool } = require('../db/pool');

(async () => {
  const [username, name] = process.argv.slice(2);
  if (!username || !name) throw new Error('usage: npm run admin:create -- <username> "<name>"');
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    password = await rl.question('Password (at least 10 characters): ');
    rl.close();
  }
  if (password.length < 10) throw new Error('The password must be at least 10 characters.');
  const a = await repos.admins.upsert({ username, name, passwordHash: await bcrypt.hash(password, 12) });
  console.log(`Saved login "${a.username}" for ${a.name}.`);
  await pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
