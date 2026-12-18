'use strict';
// Staff logins from the ADMIN_USERS environment variable, for hosts where the production
// database can't be reached from outside (Netlify Database). One login per line (or separated
// by ";"):  username|Display name|bcrypt hash   Make a line with: npm run admin:create -- --env kavya "Kavya"
// Only hashes are stored, never passwords. Each start-up adds the logins or updates them.
const repos = require('../repos');

function parse(text) {
  return String(text || '').split(/[\n;]+/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const [username, name, hash] = line.split('|').map((x) => (x || '').trim());
    if (!/^[a-z0-9._-]{2,40}$/i.test(username) || !name || !/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(hash || '')) {
      throw new Error(`ADMIN_USERS: a line is not "username|Display name|bcrypt hash" (username: ${username || '?'})`);
    }
    return { username: username.toLowerCase(), name, passwordHash: hash };
  });
}

async function load(text = process.env.ADMIN_USERS) {
  for (const a of parse(text)) await repos.admins.upsert(a);
}

module.exports = { parse, load };
