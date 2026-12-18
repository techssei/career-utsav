'use strict';
// The six stall games: content (data/*.json) and the database side of the match engine.
// Game names, descriptions and the course line can be edited in the admin; everything else
// about a game (rounds, timing, colours, the comic) comes from data/games.json.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pool, query } = require('../db/pool');
const { Engine, hydrate, dehydrate, httpErr, LOBBY_MS } = require('./engine');
const U = require('./util');

const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', f), 'utf8'));
const CFG = read('games.json');
const DATA = {
  crisis: read('crisis.json'), prices: read('prices.json'), emoji: read('emoji.json'), rocket: read('rocket.json'),
  brands: read('brands.json'), claims: read('claims.json'), logos: read('logos.json'), logoArt: logoArt()
};

/**
 * The logo drawings from public/play/logos.js, by brand id. The phone is sent the drawing, not
 * the id: the id is the brand's name, so sending it would give the answer away. Ids inside a
 * drawing (gradients such as "mcc") are renamed for the same reason.
 */
function logoArt() {
  const window = {};
  require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'play', 'logos.js'), 'utf8'), { window });
  return Object.fromEntries(read('logos.json').map(({ id }) => {
    let svg = window.logoSvg(id);
    [...new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map((x) => x[1]))].forEach((old, i) => {
      svg = svg.split(`id="${old}"`).join(`id="d${i}"`).split(`#${old})`).join(`#d${i})`).split(`"#${old}"`).join(`"#d${i}"`);
    });
    return [id, svg];
  }));
}

/** Adds any of the six games missing from the database. Older games are switched off. */
async function seed() {
  for (const [i, g] of CFG.games.entries()) {
    await query(`INSERT INTO games (slug, name, description, after_text, max_score, position, active, table_open)
      VALUES ($1,$2,$3,$4,100,$5,true,$6) ON CONFLICT (slug) DO NOTHING`,
    [g.id, g.name, g.tagline, g.revealLine, i + 1, g.modes.includes('offline') && !!g.offlineDefault]);
  }
  await query('UPDATE games SET active = false WHERE slug IS NULL AND active');
}

/**
 * The games as the phones and the host console see them: the JSON, plus what the admin set.
 * `all`: include games switched off in the admin (a match already running must still finish).
 * `db`: the client of an open transaction, so it doesn't take a second pool connection.
 */
async function games({ all = false, db = null } = {}) {
  const rows = (await (db || pool).query('SELECT id, slug, name, description, after_text, active, table_open FROM games WHERE slug IS NOT NULL')).rows;
  const bySlug = Object.fromEntries(rows.map((r) => [r.slug, r]));
  return CFG.games.filter((g) => bySlug[g.id] && (all || bySlug[g.id].active)).map((g) => {
    const r = bySlug[g.id];
    return { ...g, dbId: r.id, name: r.name || g.name, tagline: r.description || g.tagline, revealLine: r.after_text || g.revealLine, tableOpen: r.table_open };
  });
}

const displayName = (p) => U.displayName({ ...p, code: p.code });

// ---------- matches ----------
// Every request loads the match, locks it, runs one engine step and saves it, so two phones
// answering at the same moment can't overwrite each other.

async function seenFor(client, playerIds, slug) {
  const r = await client.query('SELECT player_id, qid FROM seen_questions WHERE player_id = ANY($1) AND game_slug = $2', [playerIds, slug]);
  const by = {};
  for (const x of r.rows) (by[x.player_id] = by[x.player_id] || new Set()).add(x.qid);
  return by;
}

/** The engine's store for one request. Writes are collected and done in the same transaction. */
function shim(seen, people) {
  const effects = { seen: [], scores: [] };
  return {
    effects,
    seenSet: (codes) => { const s = new Set(); for (const c of codes) for (const q of (seen[c] || [])) s.add(q); return s; },
    markSeen: (code, game, qids) => effects.seen.push({ code, game, qids }),
    addScore: (row) => { const id = crypto.randomUUID(); effects.scores.push({ ...row, id }); return { id }; },
    playerByCode: (code) => people[code] || null
  };
}

async function flush(client, m, effects, gameList) {
  for (const s of effects.seen) {
    await client.query(`INSERT INTO seen_questions (player_id, game_slug, qid) SELECT $1, $2, unnest($3::text[])
      ON CONFLICT DO NOTHING`, [Number(s.code), s.game, s.qids]);
  }
  for (const s of effects.scores) {
    const g = gameList.find((x) => x.id === s.game);
    const saved = await client.query(`INSERT INTO plays (request_id, player_id, game_id, score, points, mode, result, opponent_id, seconds, match_id)
      VALUES ($1,$2,$3,$4,$4,'phone',$5,$6,$7,$8)
      ON CONFLICT (player_id, game_id) WHERE voided_at IS NULL DO NOTHING RETURNING id`,
    [s.id, Number(s.code), g.dbId, Math.max(0, Math.min(100, Math.round(s.score))), s.result, s.opponent ? Number(s.opponent) : null,
      Math.round(s.ms / 100) / 10, m.id]);
    // Already played this game (at a table, say) while the match ran: this one doesn't count.
    if (!saved.rows.length) for (const p of m.players) if (p.scoreRowId === s.id) p.scoreRowId = null;
  }
}

async function people(client, ids) {
  const r = await client.query('SELECT id, code, name, hidden FROM players WHERE id = ANY($1)', [ids]);
  return Object.fromEntries(r.rows.map((p) => [String(p.id), p]));
}

async function save(client, m, isNew) {
  const st = dehydrate(m);
  const ids = m.players.map((p) => Number(p.code));
  if (isNew) {
    await client.query(`INSERT INTO matches (id, join_code, game_slug, phase, player_ids, state) VALUES ($1,$2,$3,$4,$5,$6)`,
      [m.id, m.phase === 'lobby' ? m.code : null, m.gameId, m.phase, ids, st]);
  } else {
    await client.query(`UPDATE matches SET join_code = $2, phase = $3, player_ids = $4, state = $5, updated_at = now() WHERE id = $1`,
      [m.id, m.phase === 'lobby' ? m.code : null, m.phase, ids, st]);
  }
}

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Runs `fn(engine, match)` on a locked match and saves what changed. `extra`: another player id to load. */
async function withMatch(id, fn, extra) {
  return tx(async (client) => {
    const r = await client.query('SELECT state FROM matches WHERE id = $1 FOR UPDATE', [id]);
    if (!r.rows.length) throw httpErr(404, 'Match not found');
    // Every game, including ones switched off since this match began: it must still be able to
    // finish (and be abandoned), or the player is locked out of all games until it times out.
    const list = await games({ all: true, db: client });
    const state = r.rows[0].state;
    if (!list.find((g) => g.id === state.gameId)) throw httpErr(404, 'This game is closed right now.');
    const m = hydrate(state, list, DATA);
    const ids = m.players.map((p) => Number(p.code)).concat(extra ? [extra] : []);
    const store = shim(await seenFor(client, ids, m.gameId), await people(client, ids));
    const before = JSON.stringify(dehydrate(m));
    const out = fn(new Engine({ games: list, data: DATA, store }), m);
    await flush(client, m, store.effects, list);
    if (JSON.stringify(dehydrate(m)) !== before) await save(client, m, false);
    return out;
  });
}

async function activeMatchIds(playerId) {
  const r = await query(`SELECT id FROM matches WHERE player_ids @> ARRAY[$1::int] AND phase NOT IN ('done', 'abandoned')
    AND updated_at > now() - interval '30 minutes' ORDER BY created_at DESC`, [playerId]);
  return r.rows.map((x) => x.id);
}

async function abandonAll(playerId) {
  for (const id of await activeMatchIds(playerId)) await withMatch(id, (e, m) => e.abandon(m, String(playerId)));
}

async function hasPlayed(playerId, slug) {
  return (await query(`SELECT 1 FROM plays y JOIN games g ON g.id = y.game_id
    WHERE y.player_id = $1 AND g.slug = $2 AND y.voided_at IS NULL`, [playerId, slug])).rows.length > 0;
}

async function createMatch(playerId, slug, mode) {
  const list = await games();
  const g = list.find((x) => x.id === slug);
  if (!g) throw httpErr(400, 'Unknown game');
  if (!g.modes.includes('online')) throw httpErr(400, 'That game is played at the table with a host.');
  if (await hasPlayed(playerId, slug)) throw httpErr(409, 'You have already played this game. Try another one!');
  await abandonAll(playerId);
  for (let attempt = 0; ; attempt++) {
    try {
      return await tx(async (client) => {
        const code = String(playerId);
        const store = shim(await seenFor(client, [playerId], slug), await people(client, [playerId]));
        const joinCode = mode === 'h2h' ? String(Math.floor(1000 + Math.random() * 9000)) : null;
        const m = new Engine({ games: list, data: DATA, store }).newMatch(slug, code, mode === 'h2h' ? 'h2h' : 'solo', joinCode);
        await flush(client, m, store.effects, list);
        await save(client, m, true);
        return m;
      });
    } catch (e) {
      if (e.code !== '23505' || attempt > 5) throw e; // that match code is taken: pick another
    }
  }
}

async function joinMatch(playerId, joinCode) {
  const r = await query("SELECT id, game_slug FROM matches WHERE join_code = $1 AND phase = 'lobby'", [String(joinCode || '').trim()]);
  if (!r.rows.length) throw httpErr(404, 'No open match with that code. Check the 4 digits.');
  const { id, game_slug: slug } = r.rows[0];
  if (await hasPlayed(playerId, slug)) throw httpErr(409, 'You have already played this game. Try another one!');
  const mine = await activeMatchIds(playerId);
  if (!mine.includes(id)) await abandonAll(playerId);
  return withMatch(id, (e, m) => {
    e.tick(m);
    if (m.phase !== 'lobby') throw httpErr(404, 'No open match with that code. Check the 4 digits.');
    if (m.players[0].code === String(playerId)) throw httpErr(400, "That's your own match code. Give it to a friend!");
    e.join(m, String(playerId));
    return m;
  }, playerId);
}

/**
 * Lets the clock finish matches nobody is watching any more, so their scores are saved, and
 * closes lobbies nobody joined (freeing their join codes).
 */
async function sweep(limit = 5) {
  const r = await query(`SELECT id FROM matches WHERE (phase NOT IN ('done', 'abandoned', 'lobby') AND updated_at < now() - interval '90 seconds')
    OR (phase = 'lobby' AND created_at < now() - make_interval(secs => $2)) ORDER BY updated_at LIMIT $1`, [limit, LOBBY_MS / 1000]);
  for (const { id } of r.rows) {
    await withMatch(id, (e, m) => {
      e.tick(m, Date.now() + 10 * 60 * 1000); // far enough ahead that every timer has run out
      if (m.phase !== 'done') m.phase = 'abandoned';
    }).catch(async (e) => {
      // Push it to the back of the queue, so one broken match can't block the others for ever.
      console.error('sweep failed for a match:', e.message);
      await query('UPDATE matches SET updated_at = now() WHERE id = $1', [id]).catch(() => {});
    });
  }
}

/** Runs sweep() at most every 30 s across all instances, whoever happens to ask. */
async function maybeSweep() {
  const r = await query(`UPDATE settings SET swept_at = now()
    WHERE swept_at IS NULL OR swept_at < now() - interval '30 seconds' RETURNING 1`);
  if (!r.rows.length) return;
  await sweep();
  await require('../lib/limit').prune();
}

module.exports = { CFG, DATA, seed, games, displayName, withMatch, createMatch, joinMatch, abandonAll, activeMatchIds, hasPlayed, sweep, maybeSweep, httpErr };
