(() => {
  const SLOTS = 10;
  const board = document.getElementById('board');
  const rows = new Map(); let lastTop = []; let lastUrl = ''; let state = null; let leader = null; let firstPaint = true;
  const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : '#' + r);
  const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt !== undefined) e.textContent = txt; return e; };
  const gameById = {};
  function rowH() { return board.clientHeight / SLOTS; }

  function makeRow(p, games) {
    const r = el('div', 'brow enter'); r.append(el('div', 'fill'), el('div', 'rk'), el('div', 'nm'));
    const pips = el('div', 'pips'); games.forEach((g) => { const d = el('div', 'pip', g.emoji); d.dataset.g = g.id; d.style.setProperty('--pc', g.color); pips.append(d); });
    r.append(pips); const tot = el('div', 'tot'); r.append(tot); return r;
  }

  function render(s) {
    state = s; s.games.forEach((g) => (gameById[g.id] = g));
    document.getElementById('s-players').textContent = s.counts.players;
    document.getElementById('s-plays').textContent = s.counts.plays;
    // QR
    if (s.joinUrl !== lastUrl) {
      lastUrl = s.joinUrl;
      try { const q = qrcode(0, 'M'); q.addData(s.joinUrl); q.make(); document.getElementById('qr').innerHTML = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); } catch (e) { document.getElementById('qr').textContent = ''; }
      document.getElementById('url').textContent = s.joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
    }
    // legend
    const lg = document.getElementById('legend'); if (!lg.childElementCount) s.games.forEach((g) => lg.append(el('span', '', g.emoji + ' ' + g.short)));
    // announcement
    const ft = document.getElementById('ft');
    if (s.announcement) { ft.className = 'ft'; ft.textContent = s.announcement; } else { ft.className = 'ft plain'; ft.textContent = 'Scan the QR to join. Your score = the average of the games you play (out of 100).'; }
    // feed
    const feed = document.getElementById('feed'); const sig = s.recent.map((r) => r.id).join();
    if (feed.dataset.sig !== sig) {
      feed.dataset.sig = sig; feed.replaceChildren();
      s.recent.slice(0, 6).forEach((r) => { const g = gameById[r.game] || { emoji: '🎮', name: r.game }; const e = el('div', 'ev'); e.append(el('span', 'e', g.emoji)); const t = el('span'); t.append(document.createTextNode('')); const b = el('b', '', r.name); t.append(b, document.createTextNode(` scored ${r.score} in ${g.name}`)); e.append(t); feed.append(e); });
    }
    // board
    const H = rowH(); const top = s.top.slice(0, SLOTS); const keep = new Set(top.map((p) => p.key));
    for (const [code, r] of rows) if (!keep.has(code) && !code.startsWith('ghost')) { r.style.opacity = 0; setTimeout(() => { r.remove(); rows.delete(code); }, 700); }
    top.forEach((p, i) => {
      let r = rows.get(p.key);
      if (!r) { r = makeRow(p, s.games); rows.set(p.key, r); board.append(r); r.style.transform = `translateY(${i * H}px)`; requestAnimationFrame(() => requestAnimationFrame(() => r.classList.remove('enter'))); }
      r.style.height = (H - 8) + 'px';
      r.style.transform = `translateY(${i * H}px)`;
      r.className = 'brow' + (p.rank <= 3 ? ' r' + p.rank : '');
      r.children[1].textContent = medal(p.rank); r.children[2].textContent = p.name;
      r.firstChild.style.width = Math.min(100, (p.total / s.maxTotal) * 100) + '%';
      r.querySelectorAll('.pip').forEach((d) => d.classList.toggle('on', p.best[d.dataset.g] !== undefined));
      const t = r.querySelector('.tot'); const old = Number(t.dataset.v || -1);
      t.replaceChildren(document.createTextNode(p.total), Object.assign(el('small', '', ' /' + s.maxTotal)));
      if (old !== -1 && old !== p.total) { r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 1800); }
      t.dataset.v = p.total;
    });
    // ghost rows to fill the board
    for (const code of [...rows.keys()]) if (code.startsWith('ghost')) { rows.get(code).remove(); rows.delete(code); }
    for (let i = top.length; i < SLOTS; i++) {
      const r = el('div', 'brow ghost'); r.style.height = (H - 8) + 'px'; r.style.transform = `translateY(${i * H}px)`;
      r.append(el('div', 'rk', '#' + (i + 1)), el('div', 'nm', i === top.length ? 'Your name could be here' : '')); rows.set('ghost' + i, r); board.append(r);
    }
    // new leader celebration
    if (top[0] && !firstPaint && leader && leader !== top[0].key && top[0].total > 0) celebrate(top[0].name);
    leader = top[0] ? top[0].key : null; firstPaint = false;
  }

  function celebrate(name) {
    const c = document.getElementById('crown'); c.textContent = '👑 NEW LEADER: ' + name; c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return; // the crown text is enough
    const fx = document.getElementById('fx'); const x = fx.getContext('2d'); fx.width = innerWidth; fx.height = innerHeight;
    const cols = ['#FDB827', '#18B4E8', '#F59CB8', '#12A663', '#F7771F', '#EF4B3A']; let ps = [];
    for (let i = 0; i < 220; i++) ps.push({ x: innerWidth / 2, y: innerHeight / 2, vx: (Math.random() - .5) * 34, vy: -Math.random() * 30 - 4, r: Math.random() * 9 + 5, c: cols[i % 6], l: 1 });
    (function step() { x.clearRect(0, 0, fx.width, fx.height); ps = ps.filter((p) => p.l > 0); ps.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += .8; p.l -= .008; x.globalAlpha = Math.max(p.l, 0); x.fillStyle = p.c; x.fillRect(p.x, p.y, p.r * 2, p.r); }); if (ps.length) requestAnimationFrame(step); else x.clearRect(0, 0, fx.width, fx.height); })();
  }

  // Live feed: one request every 4 s while the screen is showing, slower after failures.
  // (The server can't hold a stream open on a serverless host, so the old stream was a poll anyway.)
  const conn = document.getElementById('conn');
  function connect() {
    let fails = 0;
    const tick = async () => {
      if (!document.hidden) {
        try {
          const r = await fetch('api/tv', { signal: AbortSignal.timeout(10000) });
          if (!r.ok) throw new Error(r.status);
          const s = await r.json(); fails = 0; conn.textContent = ''; render(s);
        } catch (e) { fails++; conn.textContent = 'reconnecting…'; }
      }
      setTimeout(tick, fails ? Math.min(30000, 4000 * 2 ** fails) : 4000);
    };
    tick();
  }
  (function garland() {
    const g = document.getElementById('garland'); const W = 1920; const n = 34; const seg = W / n; const cols = ['#EF4B3A', '#FDB827', '#12A663', '#18B4E8', '#F59CB8', '#F7771F'];
    let d = 'M0 4'; for (let i = 0; i < n; i++) d += ` Q${(i + .5) * seg} 24 ${(i + 1) * seg} 4`;
    g.innerHTML = `<div><svg viewBox="0 0 ${W} 34" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="#14214F" stroke-width="3"/></svg></div>` + Array.from({ length: n }, (_, i) => `<i style="left:calc(${((i + .5) / n) * 100}% - 6px);--bc:${cols[i % 6]};animation-delay:${-(i % 5) * .35}s,${-(i % 4) * .6}s;top:calc(var(--u)*1.2);width:calc(var(--u)*1.4);height:calc(var(--u)*2)"></i>`).join('');
  })();
  connect();
  addEventListener('resize', () => state && render(state));
})();
