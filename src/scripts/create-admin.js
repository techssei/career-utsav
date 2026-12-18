'use strict';
// Add a staff login, or reset its password:  npm run admin:create -- kavya "Kavya"
// On Netlify (the production database can't be written from outside), print a line for the
// ADMIN_USERS environment variable instead:  npm run admin:create -- --env kavya "Kavya"
// The password is prompted for without being shown (or read from ADMIN_PASSWORD), never taken
// from the command line.
const bcrypt = require('bcryptjs');

/** Reads a line from the terminal without echoing it. */
function askHidden(prompt) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) { // piped in: just read the first line
      let buf = '';
      stdin.setEncoding('utf8');
      stdin.on('data', (d) => { buf += d; });
      stdin.on('end', () => resolve(buf.split(/\r?\n/)[0]));
      stdin.on('error', reject);
      return;
    }
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let out = '';
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stdout.write('\n'); resolve(out);
      } else if (ch === '\u0003') {
        stdin.setRawMode(false); reject(new Error('Cancelled.'));
      } else if (ch === '\u007f' || ch === '\b') out = out.slice(0, -1);
      else out += ch;
    };
    stdin.on('data', onData);
  });
}

(async () => {
  const args = process.argv.slice(2);
  const env = args[0] === '--env';
  const [username, name] = env ? args.slice(1) : args;
  if (!username || !name) throw new Error('usage: npm run admin:create -- [--env] <username> "<name>"');
  if (env && !/^[a-z0-9._-]{2,40}$/i.test(username)) throw new Error('Use 2-40 letters, digits, dots, dashes or underscores for the username.');
  if (env && name.includes('|')) throw new Error('The name can\'t contain "|".');
  const password = process.env.ADMIN_PASSWORD || await askHidden('Password (at least 10 characters, not shown): ');
  if (password.length < 10) throw new Error('The password must be at least 10 characters.');
  const passwordHash = await bcrypt.hash(password, 12);
  if (env) {
    console.log('\nAdd this line to the ADMIN_USERS environment variable on Netlify (one line per login):\n');
    console.log(`${username.toLowerCase()}|${name}|${passwordHash}`);
    return;
  }
  const repos = require('../repos');
  const { pool } = require('../db/pool');
  const a = await repos.admins.upsert({ username, name, passwordHash });
  console.log(`Saved login "${a.username}" for ${a.name}.`);
  await pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
