(() => {
  const $app = document.getElementById('app');
  let PIN = sessionStorage.getItem('host_pin') || '';
  let OV = null; let tab = 'score'; let timer = null;
  const S = { game: null, mode: 2, codes: ['', ''], who: [null, null], tallies: [[], []], manual: ['', ''], saved: null };

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (v === null || v === undefined || v === false) continue; if (k === 'class') el.className = v; else if (k === 'style') el.style.cssText = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v); }
    for (const kid of kids.flat(Infinity)) { if (kid === null || kid === undefined || kid === false) continue; el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
    return el;
  }
  async function api(method, url, body, raw) {
    const r = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-host-pin': PIN }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) })
      .catch(() => { throw new Error('No connection. Check the internet and try again.'); });
    if (raw && r.ok) return r;
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { PIN = ''; sessionStorage.removeItem('host_pin'); throw new Error('PIN'); }
    if (!r.ok) throw Object.assign(new Error(j.error || 'Error'), { status: r.status, dup: j.dup });
    return j;
  }
  const toast = (m) => { const e = h('div', { class: 'toast' }, m); document.body.append(e); setTimeout(() => e.remove(), 2800); };
  // Button handlers: show what went wrong instead of failing silently.
  const safe = (fn) => async (...a) => { try { await fn(...a); } catch (e) { if (e.message === 'PIN') login('PIN needed again'); else toast(e.message); } };
  // Half-typed boxes (walk-up player, TV message, link): the 5 s refresh must not wipe them.
  const typing = () => [...document.querySelectorAll('[data-draft]')].some((x) => x.value !== x.defaultValue);
  const isCode = (c) => /^\d{4,5}$/.test(c); // 4 digits, 5 once all 4-digit codes are used
  const game = (id) => OV.games.find((g) => g.id === id);
  const ago = (ts) => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? 'just now' : m + ' min ago'; };

  function login(note) {
    clearInterval(timer);
    const inp = h('input', { class: 'in', type: 'password', placeholder: 'Host PIN', style: 'font-size:22px;text-align:center', autofocus: true });
    const msgEl = h('div', { class: 'err mt' + (note ? '' : ' hide') }, note || '');
    const go = async (e) => {
      e.preventDefault(); PIN = inp.value;
      try { await load(); sessionStorage.setItem('host_pin', PIN); start(); }
      catch (x) { msgEl.textContent = x.message === 'PIN' ? 'Wrong PIN. Try again.' : x.message; msgEl.classList.remove('hide'); }
    };
    $app.replaceChildren(h('div', { class: 'card', style: 'max-width:380px;margin:12vh auto' }, h('h2', { style: 'margin:0 0 12px' }, '🎛️ Host console'), h('form', { onsubmit: go }, inp, h('button', { class: 'btn mt', type: 'submit' }, 'Open')), msgEl));
  }
  async function load() { OV = await api('GET', 'api/host/overview'); return OV; }
  function start() { if (!S.game) S.game = (OV.games.find((g) => g.offlineOpen) || {}).id || null; draw(); clearInterval(timer); timer = setInterval(async () => { if (typing() || (document.activeElement && document.activeElement.tagName === 'INPUT')) { try { await load(); badge(); } catch (e) { if (e.message === 'PIN') login('PIN needed again'); } return; } try { await load(); draw(true); } catch (e) { if (e.message === 'PIN') login('PIN needed again'); } }, 5000); }
  function badge() { const n = document.querySelector('.tab[data-t=queue] .n'); if (n) n.textContent = OV.queue.length; }

  function draw(soft) {
    const sc = window.scrollY;
    const tabs = [['score', '✍️ Score'], ['queue', '🪑 Queue'], ['players', '👥 Players'], ['script', '📜 Script'], ['setup', '⚙️ Setup']];
    const bar = h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: 'tab' + (tab === k ? ' on' : ''), 'data-t': k, onclick: () => { tab = k; draw(); } }, l, k === 'queue' && OV.queue.length ? h('span', { class: 'n' }, OV.queue.length) : null)));
    const body = { score: scoreTab, queue: queueTab, players: playersTab, script: scriptTab, setup: setupTab }[tab]();
    $app.replaceChildren(h('div', { class: 'row between', style: 'margin-bottom:6px' }, h('div', { style: 'font-weight:800;font-size:20px' }, '🎛️ Host console'), h('div', { class: 'row' }, h('span', { class: 'chip' }, `👥 ${OV.stats.players}`), h('span', { class: 'chip' }, `🎮 ${OV.stats.plays}`), h('a', { class: 'chip', href: 'tv', target: '_blank' }, '📺 TV'))), bar, body);
    if (soft) window.scrollTo(0, sc);
  }

  // ---------- SCORE ----------
  function offlineGames() { return OV.games.filter((g) => g.modes.includes('offline')); }
  function resetForm() { S.codes = ['', '']; S.who = [null, null]; S.tallies = [[], []]; S.manual = ['', '']; }
  function totalOf(i) {
    if (S.manual[i] !== '') return Math.max(0, Math.min(100, Number(S.manual[i]) || 0));
    return (S.tallies[i] || []).reduce((a, b) => a + (b || 0), 0);
  }
  async function lookup(i, code) {
    S.codes[i] = code.toUpperCase();
    if (isCode(S.codes[i])) { try { S.who[i] = await api('GET', 'api/host/player?code=' + S.codes[i]); } catch (e) { S.who[i] = { error: e.message }; } } else S.who[i] = null;
    draw(true);
    const inp = document.querySelectorAll('.pcard input.code')[i]; if (inp) { inp.focus(); inp.setSelectionRange(99, 99); }
  }
  function scoreTab() {
    const gs = offlineGames();
    const g = S.game && game(S.game);
    if (!g) return h('div', { class: 'card' }, 'No table games set up.');
    const helper = g.helper;
    const players = S.mode === 1 ? [0] : [0, 1];
    const cards = players.map((i) => {
      const w = S.who[i];
      const t = S.tallies[i];
      const cells = helper ? Array.from({ length: helper.rows }, (_, r) => {
        const v = t[r] || 0; const opts = helper.options; const idx = opts.indexOf(v);
        const cls = v === 0 ? '' : idx === 0 ? ' v1' : idx === 1 && opts.length > 2 ? ' v2' : ' v3';
        return h('button', { class: 'cell' + cls, onclick: () => { const cur = t[r] || 0; const nonzero = opts.filter((o) => o > 0); const at = nonzero.indexOf(cur); t[r] = cur === 0 ? nonzero[0] : at + 1 < nonzero.length ? nonzero[at + 1] : 0; S.manual[i] = ''; draw(true); } }, h('small', {}, r + 1), v || '·');
      }) : [];
      return h('div', { class: 'pcard' + (w && !w.error ? ' ok' : '') },
        h('div', { class: 'pix small muted', style: 'margin-bottom:6px' }, S.mode === 1 ? 'Player' : 'Player ' + 'AB'[i]),
        h('input', { class: 'code', maxlength: 5, inputmode: 'numeric', placeholder: 'CODE', value: S.codes[i], oninput: (e) => lookup(i, e.target.value) }),
        h('div', { class: 'who' }, w ? (w.error ? '❌ ' + w.error : `✅ ${w.name}`) : ''),
        w && !w.error && w.best[S.game] !== undefined ? h('div', { class: 'small muted' }, `Current best here: ${w.best[S.game]}`) : null,
        helper ? h('div', { class: 'tally' }, cells) : null,
        helper ? h('div', { class: 'small muted mt' }, helper.labels.join(' → ') + ' (tap a box to change it)') : null,
        h('div', { class: 'total' }, totalOf(i), h('small', { class: 'muted', style: 'font-size:16px' }, ' /100')),
        h('input', { class: 'in', type: 'number', min: 0, max: 100, inputmode: 'numeric', placeholder: 'or type the total directly', value: S.manual[i], oninput: (e) => { S.manual[i] = e.target.value; const tt = document.querySelectorAll('.pcard .total')[S.mode === 1 ? 0 : i]; if (tt) tt.firstChild.textContent = totalOf(i); } }));
    });
    const save = async (force) => {
      const entries = players.map((i) => ({ code: S.codes[i], score: totalOf(i) }));
      if (entries.some((e) => !isCode(e.code))) return toast('Enter every player code first.');
      try {
        const j = await api('POST', 'api/host/score', { game: S.game, entries, force });
        S.saved = j.saved; resetForm(); await load(); draw();
      } catch (e) { if (e.dup && confirm(e.message)) save(true); else if (!e.dup) toast(e.message); }
    };
    return h('div', {},
      S.saved ? h('div', { class: 'banner' }, '✅ Saved: ', S.saved.map((s) => `${s.name} ${s.score} (now #${s.rank}, total ${s.total})`).join('   |   '), ' ',
        h('button', { class: 'link', onclick: safe(async () => { for (const s of S.saved) await api('POST', 'api/host/void', { id: s.id }); S.saved = null; await load(); draw(); toast('Undone'); }) }, 'Undo')) : null,
      h('div', { class: 'gchips' }, gs.map((x) => h('button', { class: 'gchip' + (S.game === x.id ? ' on' : ''), style: `--c:${x.color}`, onclick: () => { S.game = x.id; resetForm(); draw(); } }, x.emoji + ' ' + x.name, x.offlineOpen ? '' : ' (closed)'))),
      h('div', { class: 'row mt' }, h('button', { class: 'chip', style: S.mode === 2 ? 'background:var(--yellow);color:var(--dark)' : '', onclick: () => { S.mode = 2; draw(); } }, '👥 Two players'), h('button', { class: 'chip', style: S.mode === 1 ? 'background:var(--yellow);color:var(--dark)' : '', onclick: () => { S.mode = 1; draw(); } }, '🧍 One player (vs host)')),
      h('div', { class: 'two mt' }, cards),
      h('button', { class: 'btn green mt', onclick: () => save(false) }, '💾 Save scores to the leaderboard'),
      h('h3', {}, 'Last entries'), recentList());
  }
  function recentList() {
    return OV.recent.slice(0, 10).map((r) => { const g = game(r.game) || {}; return h('div', { class: 'li', style: r.void ? 'opacity:.4;text-decoration:line-through' : '' }, h('span', {}, g.emoji), h('span', { class: 'nm' }, `${r.name || r.code}`), h('span', { class: 'chip' }, g.name), h('span', { class: 'chip' }, r.mode), h('b', { class: 'cd' }, r.score), h('span', { class: 'small muted' }, ago(r.ts)), !r.void ? h('button', { class: 'chip', onclick: safe(async () => { if (confirm(`Remove ${r.name}'s ${r.score} in ${g.name}?`)) { await api('POST', 'api/host/void', { id: r.id }); await load(); draw(true); } }) }, 'Remove') : null); });
  }

  // ---------- QUEUE ----------
  function queueTab() {
    const out = [h('p', { class: 'muted' }, 'Players who tapped "Play at the table" on their phone. Tap A or B to drop them into the score form.')];
    const open = OV.games.filter((g) => g.modes.includes('offline'));
    for (const g of open) {
      const q = OV.queue.filter((x) => x.game === g.id);
      out.push(h('h3', {}, `${g.emoji} ${g.name} `, h('span', { class: 'chip' }, q.length + ' waiting')));
      if (!q.length) out.push(h('div', { class: 'muted small' }, 'Nobody in line.'));
      q.forEach((x) => out.push(h('div', { class: 'li' }, h('span', { class: 'cd' }, x.code), h('span', { class: 'nm' }, x.name || ''), h('span', { class: 'small muted' }, ago(x.ts)),
        h('button', { class: 'btn sm', style: 'width:auto', onclick: () => send(x, 0) }, '→ A'), h('button', { class: 'btn sm alt', style: 'width:auto', onclick: () => send(x, 1) }, '→ B'), h('button', { class: 'chip', onclick: safe(async () => { await api('POST', 'api/host/queue/remove', { id: x.id }); await load(); draw(true); }) }, '✕'))));
    }
    return h('div', {}, out);
  }
  function send(x, i) { S.game = x.game; S.mode = 2; S.codes[i] = x.code; tab = 'score'; lookup(i, x.code).then(() => { draw(); }); }

  // ---------- PLAYERS ----------
  let pq = ''; let plist = null; let created = null;
  const search = safe(async () => { plist = await api('GET', 'api/host/players?q=' + encodeURIComponent(pq)); draw(true); });
  function playersTab() {
    if (plist === null) search();
    const nm = h('input', { class: 'in', placeholder: 'Name', 'data-draft': true }), mb = h('input', { class: 'in', placeholder: 'Mobile (10 digits)', inputmode: 'numeric', 'data-draft': true }), em = h('input', { class: 'in', placeholder: 'Email', type: 'email', 'data-draft': true });
    const reg = h('div', { class: 'card' }, h('b', {}, '➕ Walk-up player (no phone / needs help)'), h('div', { class: 'stack mt' }, nm, mb, em, h('button', { class: 'btn sm', onclick: async () => {
      try { const j = await api('POST', 'api/host/register', { name: nm.value, mobile: mb.value, email: em.value }); created = j; plist = null; draw(); } catch (e) { toast(e.message); } } }, 'Register and get a code')),
      created ? h('div', { class: 'banner' }, `${created.existing ? 'Already registered: ' : 'Created: '}${created.player.name} → code `, h('b', { class: 'cd' }, created.player.code)) : null);
    const q = h('input', { class: 'in', placeholder: 'Search name, mobile, email or code', value: pq, oninput: (e) => { pq = e.target.value; clearTimeout(q._t); q._t = setTimeout(search, 300); } });
    const list = (plist || []).map((p) => h('div', { class: 'li' }, h('span', { class: 'cd' }, p.code), h('div', { class: 'nm' }, p.name, h('div', { class: 'small muted' }, `${p.mobile} · ${p.email}${p.stream ? ' · ' + p.stream : ''}`)),
      h('div', { class: 'row', style: 'flex-wrap:wrap' }, OV.games.map((g) => p.best[g.id] !== undefined ? h('span', { class: 'chip', style: `border-color:${g.color}` }, g.emoji + ' ' + p.best[g.id]) : null)),
      h('button', { class: 'chip', style: p.giftClaimed ? 'background:var(--good);color:var(--dark)' : '', onclick: safe(async () => { await api('POST', 'api/host/gift', { code: p.code, claimed: !p.giftClaimed }); search(); }) }, p.giftClaimed ? '🎁 Collected' : '🎁 Give gift'),
      h('button', { class: 'chip', onclick: safe(async () => { await api('POST', 'api/host/hide', { code: p.code, hidden: !p.hidden }); search(); }) }, p.hidden ? '🙈 Hidden on TV' : '👁 Hide on TV')));
    return h('div', {}, reg, h('h3', {}, 'Find a player'), q, h('div', { class: 'mt' }, list));
  }

  // ---------- SCRIPT ----------
  let scriptGame = null; let script = null;
  const loadScript = safe(async () => { script = await api('GET', 'api/host/script?game=' + scriptGame); draw(true); });
  function scriptTab() {
    const gs = offlineGames();
    if (!gs.length) return h('div', { class: 'card' }, 'No table games set up.');
    if (!scriptGame) scriptGame = gs[0].id;
    if (!script || script.game.id !== scriptGame) loadScript();
    const head = h('div', { class: 'gchips' }, gs.map((x) => h('button', { class: 'gchip' + (scriptGame === x.id ? ' on' : ''), style: `--c:${x.color}`, onclick: () => { scriptGame = x.id; script = null; draw(); } }, x.emoji + ' ' + x.name)),
      h('button', { class: 'chip', onclick: loadScript }, '🔄 New set of questions'));
    if (!script) return h('div', {}, head, h('p', { class: 'muted' }, 'Loading…'));
    const g = script.game; const out = [];
    out.push(h('div', { class: 'card mt' }, h('b', {}, g.name), h('p', { class: 'small', style: 'margin:6px 0 0' }, g.how), g.id === 'brands' ? h('p', { class: 'small muted' }, 'Show Card 1 (slice) first. If nobody gets it, show Card 2 (half). Slice = 10 pts, half = 5 pts. First to slap the table and answer; a wrong answer locks that player out of that logo. Tick boxes on the Score tab.') : h('p', { class: 'small muted' }, 'Read each item aloud. Both players answer at the same time (hold up A/B/C or say it). Tick right answers on the Score tab.')));
    if (g.id === 'brands') {
      script.items.forEach((b, i) => out.push(h('div', { class: 'qitem' }, h('b', {}, `${i + 1}. ${b.brand}`), h('div', { class: 'small' }, '🃏 Card 1: ' + b.card1), h('div', { class: 'small muted' }, '🃏 Card 2: ' + b.card2))));
      out.push(h('h3', {}, 'Spare logos'), h('div', { class: 'muted small' }, script.spares.map((b) => b.brand).join(', ')));
    } else {
      script.items.forEach((q) => {
        const opts = q.options.map((o, k) => h('div', { class: 'opt2' + (k === q.best ? ' best' : '') }, ('ABCD'[k]) + ') ' + o, k === q.best ? '  ✅' : ''));
        out.push(h('div', { class: 'qitem' }, h('b', {}, `${q.n}. ${q.emoji || ''} ${q.title || ''}`), q.text && q.kind !== 'wild' ? h('div', { style: q.kind === 'emoji' ? 'font-size:34px' : '' }, q.text) : null,
          q.kind === 'binary' ? null : opts, q.kind === 'binary' ? h('div', { class: 'opt2 best' }, q.best === 0 ? '✅ BUY (price goes up)' : '✅ SELL (price goes down)') : null,
          q.answer ? h("div", { class: "small" }, `Answer: ${q.answer}` + (q.fact ? ` · ${q.fact}` : "")) : null, q.why ? h('div', { class: 'small muted' }, 'Why: ' + q.why) : null));
      });
    }
    return h('div', {}, head, out);
  }

  // ---------- SETUP ----------
  function setupTab() {
    const ann = h('input', { class: 'in', maxlength: 120, placeholder: 'e.g. Top scorer at 5 pm wins a prize!', value: OV.settings.announcement, 'data-draft': true });
    const ju = h('input', { class: 'in', placeholder: 'https://your-game-link/', value: OV.settings.joinUrl, 'data-draft': true });
    const sh = OV.sheets;
    const dl = (type) => safe(async () => { const r = await api('GET', 'api/host/export?type=' + type, null, true); const b = await r.blob(); const a = h('a', { href: URL.createObjectURL(b), download: `utsav-${type}.csv` }); document.body.append(a); a.click(); a.remove(); });
    return h('div', {},
      h('div', { class: 'stat3' }, h('div', { class: 'card' }, h('b', {}, OV.stats.players), 'players'), h('div', { class: 'card' }, h('b', {}, OV.stats.plays), 'games played'), h('div', { class: 'card' }, h('b', {}, OV.leaders[0] ? OV.leaders[0].total : 0), 'top score')),
      h('h3', {}, '🪑 Which table games are open for offline play?'),
      OV.games.filter((g) => g.modes.includes('offline')).map((g) => h('label', { class: 'sw' }, h('input', { type: 'checkbox', checked: g.offlineOpen, onchange: safe(async (e) => { await api('POST', 'api/host/settings', { offline: { [g.id]: e.target.checked } }); await load(); draw(true); }) }), h('span', {}, `${g.emoji} ${g.name}`, g.modes.includes('online') ? '' : '  (table only)'))),
      h('h3', {}, '📣 Message on the TV (bottom bar)'), ann, h('button', { class: 'btn sm mt', style: 'width:auto', onclick: safe(async () => { await api('POST', 'api/host/settings', { announcement: ann.value }); ann.defaultValue = ann.value; toast('Sent to the TV'); }) }, 'Show on TV'),
      h('h3', {}, '🔗 Link shown as the QR on the TV'), h('div', { class: 'small muted' }, 'Right now: ' + OV.settings.effectiveJoinUrl), ju,
      h('button', { class: 'btn sm alt mt', style: 'width:auto', onclick: safe(async () => { await api('POST', 'api/host/settings', { joinUrl: ju.value }); await load(); draw(); toast('Saved'); }) }, 'Save link'),
      h('h3', {}, '📄 Google Sheet'), h('div', { class: 'card' }, sh.enabled ? [h('div', {}, sh.lastError ? '⚠️ Last sync failed: ' + sh.lastError : sh.lastOk ? '✅ Syncing. Last OK ' + ago(sh.lastOk) : '⏳ Connected, waiting for first sync'), h('div', { class: 'small muted' }, `${sh.pending} rows waiting to be sent`), h('button', { class: 'btn sm alt mt', style: 'width:auto', onclick: safe(async () => { await api('POST', 'api/host/sheet-sync'); toast('Syncing…'); }) }, 'Sync the leaderboard tab now')] : h('div', {}, '⚪ Not connected. Everything is still saved on this server. Download the CSVs below as a backup, or see the README to connect a sheet.')),
      h('h3', {}, '⬇️ Backups'), h('div', { class: 'row', style: 'flex-wrap:wrap' }, h('button', { class: 'btn sm alt', style: 'width:auto', onclick: dl('players') }, 'Players + leaderboard (CSV)'), h('button', { class: 'btn sm alt', style: 'width:auto', onclick: dl('scores') }, 'Every score (CSV)')),
      h('h3', {}, 'Plays per game'), OV.games.map((g) => h('div', { class: 'li' }, h('span', {}, g.emoji), h('span', { class: 'nm' }, g.name), h('span', { class: 'chip' }, (OV.stats.perGame[g.id].plays) + ' plays'), h('span', { class: 'chip' }, 'avg ' + OV.stats.perGame[g.id].avg))));
  }

  (async () => { if (PIN) { try { await load(); start(); return; } catch (e) { /* fall through */ } } login(); })();
})();
