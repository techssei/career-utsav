import { $, h, send, live, points, ordinal } from './common.js';

const SHOWN = 100; // rows drawn at once; search reaches the rest
const players = new Map();
let games = [];
let filter = 'newest';
let openId = null;
let gameTouched = false; // staff chose the game by hand, so don't overwrite it
let requestId = crypto.randomUUID(); // one per score, so a retried save counts once
const arrived = new Map(); // player id -> when they appeared, for the highlight

const gameById = (id) => games.find((g) => g.id === id);
const time = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Same order as the leaderboard view: average of the games played, then more games, then
 *  whoever got there first. */
function ranking() {
  return [...players.values()].filter((p) => p.plays.length)
    .map((p) => {
      const avg = Math.round((p.plays.reduce((a, b) => a + b.points, 0) / p.plays.length) * 10) / 10;
      const last = p.plays.reduce((a, b) => (b.at > a ? b.at : a), '');
      return { p, best: { points: avg, at: last } };
    })
    .sort((a, b) => b.best.points - a.best.points || b.p.plays.length - a.p.plays.length || a.best.at.localeCompare(b.best.at) || a.p.id - b.p.id);
}

function note(message, bad = false) {
  const el = $('#note');
  el.textContent = message;
  el.classList.toggle('bad', bad);
}

/** A delete button that asks once more before acting. */
function confirmButton(label, sure, action) {
  let armed = false;
  return h('button', {
    class: 'danger', type: 'button',
    onclick: async (e) => {
      const b = e.currentTarget;
      if (!armed) {
        armed = true;
        b.textContent = sure;
        setTimeout(() => { armed = false; b.textContent = label; }, 4000);
        return;
      }
      b.disabled = true;
      const r = await action();
      b.disabled = false;
      if (r.ok) check(); else note(r.data.error, true);
    }
  }, label);
}

// ---- player list ----------------------------------------------------------------------
function matches(p, q) {
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  return p.name.toLowerCase().includes(q) || p.email.includes(q) || (digits && (p.code.startsWith(digits) || p.phone.includes(digits)));
}

function renderList() {
  const q = $('#find').value.trim().toLowerCase();
  const ranked = ranking();
  const rankOf = new Map(ranked.map((r, i) => [r.p.id, { rank: i + 1, points: r.best.points }]));
  let list = filter === 'ranked' ? ranked.map((r) => r.p) : [...players.values()].sort((a, b) => b.id - a.id);
  if (filter === 'waiting') list = list.filter((p) => !p.plays.length).reverse(); // longest wait first
  list = list.filter((p) => matches(p, q));

  $('#count').textContent = `${players.size} registered, ${ranked.length} played`;
  $('#rows').replaceChildren(...list.slice(0, SHOWN).map((p) => {
    const r = rankOf.get(p.id);
    const fresh = Date.now() - (arrived.get(p.id) || 0) < 4000;
    return h('tr', { class: [p.id === openId && 'open', fresh && 'fresh'].filter(Boolean).join(' '), onclick: () => open(p.id) },
      h('td', {}, h('button', { class: 'open-player', type: 'button', 'aria-label': `Open ${p.name}, code ${p.code}` }, p.code)),
      h('td', {}, h('span', { class: 'name' }, p.name), h('small', {}, `${p.role === 'parent' ? 'Parent' : 'Student'}, joined ${time(p.createdAt)}`)),
      h('td', { class: 'hide-small' }, p.phone, h('small', {}, p.email)),
      h('td', { class: 'hide-small num' }, String(p.plays.length)),
      h('td', { class: 'num' }, r ? String(r.points) : h('span', { class: 'waiting' }, 'Not played')),
      h('td', { class: 'num' }, r ? ordinal(r.rank) : ''));
  }));
  const empty = $('#empty');
  empty.hidden = list.length > 0 && list.length <= SHOWN;
  empty.textContent = list.length > SHOWN ? `Showing ${SHOWN} of ${list.length}. Search by code, name or phone to find anyone else.`
    : !players.size ? 'No one has registered yet. New players appear here on their own.'
      : q ? 'No player matches that. Check the code on their phone.' : filter === 'waiting' ? 'Everyone has played.' : 'No scores yet.';
}

// ---- open player ----------------------------------------------------------------------
function open(id) {
  const changed = id !== openId;
  openId = id;
  if (changed) {
    requestId = crypto.randomUUID();
    $('#score').value = '';
    note('');
    gameTouched = false;
  }
  renderPlayer();
  renderList();
  if (changed && id) {
    $('#score').focus({ preventScroll: true });
    $('#player').scrollIntoView({ block: 'nearest' });
  }
}

function renderPlayer() {
  const p = players.get(openId);
  $('#player').hidden = !p;
  $('#no-player').hidden = !!p;
  if (!p) return;
  $('#p-name').textContent = p.name;
  $('#p-code').textContent = p.code;
  $('#p-info').textContent = `${p.role === 'parent' ? 'Parent' : 'Student'}, ${p.phone}`;
  const picked = gameById(p.selectedGameId);
  $('#p-picked').textContent = p.plays.length ? `Played: ${p.plays.map((y) => gameById(y.gameId)?.name).filter(Boolean).join(', ')}` : 'Hasn\'t played a game yet.';
  // Follows the phone, even if they pick after this opens. Empty when they haven't picked, so a
  // score is never saved against the previous player's game.
  if (!gameTouched) {
    $('#game').value = picked?.active ? picked.id : '';
    renderMax();
  }
  $('#p-plays').replaceChildren(...[...p.plays].reverse().map((y) => h('li', {},
    h('span', {}, `${gameById(y.gameId)?.name}: ${y.score} of ${gameById(y.gameId)?.maxScore}`, h('small', { class: 'muted' }, ` (${time(y.at)}, ${y.by})`)),
    confirmButton('Delete score', 'Tap again to delete', () => send('DELETE', `/admin/api/plays/${y.id}`)))));
  $('#p-remove').replaceChildren(confirmButton('Remove this player', 'Tap again to remove', () => send('DELETE', `/admin/api/players/${p.id}`)));
}

function renderGameOptions() {
  const select = $('#game');
  const keep = select.value;
  const active = games.filter((g) => g.active);
  select.replaceChildren(h('option', { value: '' }, active.length ? 'Choose the game' : 'Add a game in the Games tab first'),
    ...active.map((g) => h('option', { value: g.id }, g.name)));
  if (active.some((g) => String(g.id) === keep)) select.value = keep;
  renderMax();
}
function renderMax() {
  const g = gameById(Number($('#game').value));
  $('#max').textContent = g ? `Score, out of ${g.maxScore}` : 'Score';
}

$('#score-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = players.get(openId);
  const g = gameById(Number($('#game').value));
  const raw = $('#score').value.trim();
  const score = Number(raw);
  if (!p) return;
  if (!g) { note('Choose the game they played.', true); $('#game').focus(); return; }
  if (!raw || !Number.isFinite(score) || score < 0) { note('Enter a score.', true); $('#score').focus(); return; }
  if (score > g.maxScore) { note(`The highest score for ${g.name} is ${g.maxScore}.`, true); $('#score').focus(); return; }
  const button = e.target.querySelector('button');
  button.disabled = true;
  note('Saving');
  const r = await send('POST', '/admin/api/plays', { requestId, playerId: p.id, gameId: g.id, score });
  button.disabled = false;
  if (r.ok || r.status === 409) requestId = crypto.randomUUID();
  if (!r.ok) {
    note(r.status === 0 ? 'Not confirmed: no connection. Press Save again; it won\'t be counted twice.' : r.data.error || 'Not saved. Try again.', true);
    return;
  }
  note(`Saved ${score} of ${g.maxScore} for ${p.name}.`);
  if (openId === p.id) $('#score').value = '';
  // Ready for the next code: typing replaces the old one.
  $('#find').focus();
  $('#find').select();
  check();
});
$('#game').addEventListener('change', () => { gameTouched = true; note(''); renderMax(); });

$('#find').addEventListener('input', () => {
  const q = $('#find').value.trim();
  const hit = [...players.values()].find((p) => p.code === q);
  if (hit && hit.id !== openId) open(hit.id); else renderList();
});
for (const b of document.querySelectorAll('[data-filter]')) {
  b.addEventListener('click', () => {
    filter = b.dataset.filter;
    for (const x of document.querySelectorAll('[data-filter]')) x.setAttribute('aria-pressed', String(x === b));
    renderList();
  });
}

// ---- games ------------------------------------------------------------------------------
const dialog = $('#game-dialog');
const gameForm = $('#game-form');
let editing = null;

function editGame(g) {
  editing = g;
  $('#game-dialog-title').textContent = g ? 'Edit game' : 'Add a game';
  $('#game-error').textContent = '';
  const f = gameForm.elements;
  f.name.value = g?.name ?? '';
  f.description.value = g?.description ?? '';
  f.afterText.value = g?.afterText ?? '';
  f.maxScore.value = g?.maxScore ?? 100;
  f.position.value = g?.position ?? games.length + 1;
  f.active.checked = g?.active ?? true;
  dialog.showModal();
}
gameForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = gameForm.elements;
  const button = gameForm.querySelector('[type=submit]');
  button.disabled = true;
  const r = await send(editing ? 'PUT' : 'POST', editing ? `/admin/api/games/${editing.id}` : '/admin/api/games', {
    name: f.name.value, description: f.description.value, afterText: f.afterText.value,
    maxScore: Number(f.maxScore.value), position: Number(f.position.value), active: f.active.checked
  });
  button.disabled = false;
  if (!r.ok) { $('#game-error').textContent = r.data.error || 'Not saved. Try again.'; return; }
  dialog.close();
  check();
});
$('#cancel-game').addEventListener('click', () => dialog.close());
$('#add-game').addEventListener('click', () => editGame(null));

function renderGames() {
  $('#game-list').replaceChildren(...games.map((g) => h('li', { class: 'game-row' },
    h('div', {}, h('h3', {}, g.name), h('p', { class: 'muted' }, g.description || 'No description yet.'),
      h('p', { class: 'muted' }, `Highest score ${g.maxScore}. ${g.active ? 'Showing to players.' : 'Hidden from players.'}`)),
    h('button', { class: 'link', type: 'button', 'aria-label': `Edit ${g.name}`, onclick: () => editGame(g) }, 'Edit'))));
  $('#no-games').hidden = games.length > 0;
}

for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll('[data-tab]')) {
      t.setAttribute('aria-selected', String(t === tab));
      document.getElementById(t.dataset.tab).hidden = t !== tab;
    }
  });
}
$('#sign-out').addEventListener('click', async () => { await send('POST', '/admin/api/logout'); location.href = '/admin/login'; });

// ---- live feed --------------------------------------------------------------------------
const check = live('/admin/api/changes', 2500, {
  onData(data, first) {
    const gamesChanged = JSON.stringify(games) !== JSON.stringify(data.games);
    games = data.games;
    let openChanged = gamesChanged;
    for (const p of data.players) {
      if (p.id === openId) openChanged = true;
      if (p.removed) { players.delete(p.id); continue; }
      if (!first && !players.has(p.id)) arrived.set(p.id, Date.now());
      players.set(p.id, p);
    }
    if (gamesChanged) { renderGameOptions(); renderGames(); }
    if (openId && !players.has(openId)) { openId = null; note('Player removed.'); }
    if (openChanged) renderPlayer();
    // Someone may have typed the code before that player reached this screen.
    const q = $('#find').value.trim();
    const hit = data.players.find((p) => p.code === q && !p.removed);
    if (hit && !openId) open(hit.id); else renderList();
  },
  onStatus(r) {
    if (r.status === 401) { location.href = '/admin/login'; return; }
    $('#live').classList.toggle('down', !r.ok);
    $('#live').textContent = r.ok ? 'Live' : 'Reconnecting';
  }
});
