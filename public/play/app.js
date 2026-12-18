/* Career Utsav player app. Vanilla JS, no build step.
   From the stall-games app; changed for the SSEI site: signs in with the site's player cookie
   (set by the sign-up form on the home page), and a player's score is the AVERAGE of the
   games they have played, out of 100. */
(() => {
  'use strict';
  const $app = document.getElementById('app');
  const LS = window.localStorage;
  const tryJson = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; // no flashing or shaking for these players

  // ---------- tiny DOM helper ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v; // only used for our own mascot SVG strings
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const mascotEl = (name, cls = 'm') => h('div', { class: cls, html: window.mascot(name) });

  // ---------- state ----------
  let CFG = null; // /api/config
  // Signed in by the site's httpOnly cookie only. Older versions kept the pass here; a token in
  // storage overrode the cookie, so a second person on the same phone played as the first.
  LS.removeItem('utsav_token');
  let PROFILE = tryJson(LS.getItem('utsav_profile'));
  let ME = null;
  let seenResults = new Set(tryJson(LS.getItem('utsav_seen')) || []);
  let activeLoop = null; // current polling loop (home or match)
  const gameOf = (id) => CFG.games.find((g) => g.id === id);

  // ---------- network ----------
  async function api(method, url, body) {
    let r;
    try {
      r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
    } catch (e) { throw Object.assign(new Error('No internet. Check your connection and try again.'), { net: true }); }
    const j = await r.json().catch(() => ({}));
    // 401: signed out or removed by the stall. The caller shows the sign-up form; nobody is re-registered silently.
    if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong'), { status: r.status });
    return j;
  }

  // ---------- sound, vibration, confetti ----------
  let actx = null; let muted = LS.getItem('utsav_mute') === '1';
  window.addEventListener('pointerdown', () => { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ } } }, { once: false });
  function beep(f, d = 0.12, type = 'sine', vol = 0.12, delay = 0) {
    if (muted || !actx) return;
    const t = actx.currentTime + delay; const o = actx.createOscillator(); const g = actx.createGain();
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + d + 0.02);
  }
  const sfx = {
    good() { beep(620, 0.09, 'triangle'); beep(930, 0.16, 'triangle', 0.12, 0.09); },
    bad() { beep(200, 0.22, 'sawtooth', 0.09); beep(150, 0.25, 'sawtooth', 0.09, 0.1); },
    tap() { beep(420, 0.05, 'square', 0.05); },
    tick() { beep(780, 0.06, 'square', 0.05); },
    go() { beep(880, 0.25, 'square', 0.07); },
    win() { [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.18, 'triangle', 0.12, i * 0.11)); },
  };
  const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* ignore */ } };

  const fx = document.getElementById('fx'); const fctx = fx.getContext('2d'); let parts = []; let fxRun = false;
  function confetti(n = 110) {
    if (calm()) return;
    fx.width = innerWidth * devicePixelRatio; fx.height = innerHeight * devicePixelRatio;
    const cols = ['#FDB827', '#18B4E8', '#F59CB8', '#12A663', '#F7771F', '#6A5CD6', '#EF4B3A'];
    for (let i = 0; i < n; i++) parts.push({ x: innerWidth / 2, y: innerHeight * 0.45, vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 15 - 4, r: Math.random() * 6 + 4, c: cols[i % cols.length], a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4, life: 1 });
    if (!fxRun) { fxRun = true; requestAnimationFrame(stepFx); }
  }
  function stepFx() {
    fctx.clearRect(0, 0, fx.width, fx.height);
    parts = parts.filter((p) => p.life > 0 && p.y < innerHeight + 40);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.45; p.vx *= 0.99; p.a += p.va; p.life -= 0.008;
      fctx.save(); fctx.translate(p.x * devicePixelRatio, p.y * devicePixelRatio); fctx.rotate(p.a); fctx.globalAlpha = Math.max(p.life, 0);
      fctx.fillStyle = p.c; fctx.fillRect(-p.r * devicePixelRatio, -p.r * 0.5 * devicePixelRatio, p.r * 2 * devicePixelRatio, p.r * devicePixelRatio); fctx.restore();
    }
    if (parts.length) requestAnimationFrame(stepFx); else { fxRun = false; fctx.clearRect(0, 0, fx.width, fx.height); }
  }
  function popText(txt, zero) { const el = h('div', { class: 'pop' + (zero ? ' zero' : '') }, txt); document.body.append(el); setTimeout(() => el.remove(), 1000); }
  function toast(msg, ms = 2600) { const el = h('div', { class: 'toast' }, msg); document.body.append(el); setTimeout(() => el.remove(), ms); }

  // ---------- helpers ----------
  function stopLoop() { if (activeLoop) { activeLoop(); activeLoop = null; } stopAll(); }
  let keepScroll = false; // set only by the home screen's quiet refresh
  function screen(...kids) { const y = window.scrollY; $app.replaceChildren(...kids.flat(Infinity).filter(Boolean)); window.scrollTo(0, keepScroll ? y : 0); }
  function topbar(right) {
    return h('div', { class: 'topbar' }, h('img', { src: 'img/ssei-logo-navy.png', alt: 'SSEI' }), right || h('div', { class: 'row' },
      h('button', { class: 'chip', 'aria-label': 'Sound', onclick: (e) => { muted = !muted; LS.setItem('utsav_mute', muted ? '1' : '0'); e.currentTarget.textContent = muted ? '🔇' : '🔊'; } }, muted ? '🔇' : '🔊')));
  }
  function snow() {
    const s = h('div', { class: 'snow' }); const cols = ['#F59CB8', '#FDB827', '#18B4E8', '#12A663'];
    for (let i = 0; i < 18; i++) {
      const dur = `animation-duration:${8 + Math.random() * 10}s;animation-delay:${-Math.random() * 14}s;left:${Math.random() * 100}%`;
      if (i % 3) { const z = 6 + Math.random() * 7; s.append(h('i', { class: 'd', style: `${dur};width:${z}px;height:${z}px` })); }
      else s.append(h('i', { class: 's', style: `${dur};font-size:${14 + Math.random() * 12}px;color:${cols[i % 4]}` }, '✦'));
    }
    return s;
  }
  function garland() {
    if (document.querySelector('.garland')) return;
    const W = Math.max(320, Math.min(innerWidth, 1400)); const n = Math.round(W / 56); const seg = W / n; const cols = ['#EF4B3A', '#FDB827', '#12A663', '#18B4E8', '#F59CB8', '#F7771F'];
    let d = 'M0 4'; for (let i = 0; i < n; i++) d += ` Q${(i + 0.5) * seg} 24 ${(i + 1) * seg} 4`;
    const g = h('div', { class: 'garland' }, h('div', { html: `<svg viewBox="0 0 ${W} 34" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="#14214F" stroke-width="3"/></svg>` }));
    for (let i = 0; i < n; i++) g.append(h('i', { style: `left:calc(${((i + 0.5) / n) * 100}% - 6px);--bc:${cols[i % 6]};animation-delay:${-(i % 5) * 0.35}s,${-(i % 4) * 0.6}s` }));
    document.body.prepend(g);
  }
  const setPage = (c) => { document.body.style.setProperty('--page', c || ''); const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', c || '#FFF3D6'); };
  const inkOn = (gm) => `--c:${gm.color};--k:${gm.ink}`;

  // ---------- ambient scene effects: earthquakes, floods, rain, sirens... ----------
  let ambEl = null; let ambKey = '';
  const rnd = (a, b) => a + Math.random() * (b - a);
  function ambStop() { if (ambEl) { ambEl.remove(); ambEl = null; } $app.classList.remove('quake', 'glitch', 'sway'); }
  function appFx(c) { if (calm()) return; $app.classList.remove('quake', 'glitch', 'sway'); void $app.offsetWidth; $app.classList.add(c); setTimeout(() => $app.classList.remove(c), 2600); }
  function ambient(spec) {
    ambStop(); if (!spec || calm()) return;
    const [kind, sym] = spec.split(':');
    const el = h('div', { class: 'amb ' + kind }); ambEl = el; document.body.insertBefore(el, $app);
    const add = (cls, style, txt) => el.append(h('i', { class: cls, style }, txt));
    if (kind === 'quake') {
      appFx('quake'); buzz([140, 60, 140, 60, 140, 60, 220]); beep(62, 1.1, 'sawtooth', 0.16); beep(48, 1.3, 'square', 0.1, 0.1);
      for (let i = 0; i < 16; i++) add('dust', `left:${rnd(0, 100)}%;animation-duration:${rnd(1.2, 2.6)}s;animation-delay:${rnd(0, 1.6)}s;width:${rnd(6, 12)}px;height:${rnd(6, 12)}px`);
    } else if (kind === 'rain' || kind === 'flood') {
      for (let i = 0; i < (kind === 'rain' ? 38 : 26); i++) add('drop', `left:${rnd(0, 110)}%;animation-duration:${rnd(.6, 1.1)}s;animation-delay:${-rnd(0, 1.2)}s`);
      el.append(h('div', { class: 'water' + (kind === 'rain' ? ' low' : '') }));
      if (kind === 'flood') { appFx('sway'); buzz([60, 40, 60]); }
    } else if (kind === 'wind') {
      appFx('sway');
      for (let i = 0; i < 14; i++) add('streak', `top:${rnd(6, 94)}%;animation-duration:${rnd(.9, 1.8)}s;animation-delay:${-rnd(0, 1.6)}s;width:${rnd(80, 190)}px`);
      for (let i = 0; i < 6; i++) add('leaf', `top:${rnd(10, 85)}%;animation-duration:${rnd(2, 3.4)}s;animation-delay:${-rnd(0, 3)}s`, '🍃');
    } else if (kind === 'alarm') {
      add('siren l'); add('siren r'); buzz([90, 70, 90, 70, 90]);
      [0, 0.28, 0.56, 0.84].forEach((t, i) => beep(i % 2 ? 660 : 880, 0.22, 'square', 0.05, t));
    } else if (kind === 'glitch') {
      appFx('glitch'); buzz([30, 30, 30, 30, 60]);
      for (let i = 0; i < 8; i++) add('bar', `top:${rnd(0, 96)}%;height:${rnd(5, 16)}px;background:${['#EF4B3A', '#18B4E8', '#FDB827', '#12A663'][i % 4]};animation-delay:${-rnd(0, .7)}s`);
      [0, .09, .22, .3].forEach((t) => beep(rnd(150, 900), 0.05, 'sawtooth', 0.05, t));
    } else if (kind === 'fall' || kind === 'rise') {
      for (let i = 0; i < 16; i++) add('pt' + (kind === 'rise' ? ' up' : ''), `left:${rnd(2, 92)}%;${kind === 'rise' ? 'top:100%;' : ''}animation-duration:${rnd(2.4, 4.6)}s;animation-delay:${rnd(0, 2)}s;font-size:${rnd(22, 38)}px`, sym);
    } else if (kind === 'burst') {
      for (let i = 0; i < 20; i++) { const a = rnd(0, 6.28); const r = rnd(120, 300); add('burst', `--dx:${Math.cos(a) * r}px;--dy:${Math.sin(a) * r - 80}px;--r:${rnd(-200, 200)}deg;font-size:${rnd(22, 40)}px;animation-delay:${rnd(0, .15)}s`, sym); }
    } else if (kind === 'crash') {
      appFx('quake'); buzz([200, 80, 200]); beep(90, .5, 'sawtooth', .12);
      for (let i = 0; i < 12; i++) add('pt', `left:${rnd(2, 92)}%;animation-duration:${rnd(1.2, 2.2)}s;animation-delay:${rnd(0, .8)}s;font-size:${rnd(26, 42)}px`, i % 3 ? '📉' : '💥');
    }
  }
  function stopAll() { ambStop(); ambKey = ''; }
  window.utsavFx = ambient; // handy for testing the scene effects from the console
  const letters = 'ABCD';
  const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  // ---------- registration ----------
  function registerScreen(prefill = {}) {
    stopLoop();
    let stream = prefill.stream || '';
    const err = h('div', { class: 'err hide', role: 'alert', 'aria-live': 'polite' });
    const name = h('input', { id: 'f-name', placeholder: 'Your name', autocomplete: 'name', maxlength: 40, value: prefill.name || '' });
    const mobile = h('input', { id: 'f-mobile', placeholder: '98765 43210', type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', maxlength: 14, value: prefill.mobile || '' });
    const email = h('input', { id: 'f-email', placeholder: 'you@email.com', type: 'email', autocomplete: 'email', value: prefill.email || '' });
    const consent = h('input', { type: 'checkbox', id: 'f-consent' });
    const chipEls = CFG.streams.map((s) => h('button', { type: 'button', class: s === stream ? 'on' : '', onclick: (e) => { stream = stream === s ? '' : s; chipEls.forEach((c) => c.classList.toggle('on', c.textContent === stream)); sfx.tap(); } }, s));
    const go = h('button', { class: 'btn', type: 'submit' }, "Let's play 🎮");
    const form = h('form', { class: 'form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); err.classList.add('hide'); go.disabled = true;
      try {
        const body = { name: name.value, mobile: mobile.value, email: email.value, stream, consent: consent.checked };
        const j = await fetch('api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
          .catch(() => { throw new Error('No internet. Check your connection and try again.'); })
          .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error); return d; });
        PROFILE = { name: name.value, mobile: mobile.value, email: email.value, stream };
        LS.setItem('utsav_profile', JSON.stringify(PROFILE));
        ME = j.me; for (const r of ME.results) seenResults.add(r.id); saveSeen();
        sfx.win(); confetti(70); homeScreen(true);
      } catch (ex) { err.textContent = ex.message || 'Please check your details.'; err.classList.remove('hide'); go.disabled = false; buzz(80); }
    } },
      h('div', { class: 'field' }, h('label', { for: 'f-name' }, 'Your name'), name),
      h('div', { class: 'field' }, h('label', { for: 'f-mobile' }, 'Mobile number'), h('div', { class: 'prefix' }, h('span', {}, '+91'), mobile)),
      h('div', { class: 'field' }, h('label', { for: 'f-email' }, 'Email'), email),
      h('div', { class: 'field' }, h('label', { id: 'f-stream' }, 'Your stream (optional)'), h('div', { class: 'chips', role: 'group', 'aria-labelledby': 'f-stream' }, chipEls)),
      h('label', { class: 'consent' }, consent, h('span', {}, 'I agree that SSEI can message or email me my results and tell me about courses and events. (Under 18? Please check with a parent or guardian.)')),
      err, go);
    setPage('');
    screen(snow(), topbar(h('div', { class: 'chip pix' }, '🎄 ' + CFG.event.city + ' ' + CFG.event.name)),
      h('div', { class: 'hero' },
        h('div', { class: 'stickers' }, h('span', { style: 'left:2%;top:6px' }, '🎁'), h('span', { style: 'right:3%;top:2px;animation-delay:-2s' }, '⭐'), h('span', { style: 'left:4%;top:92px;animation-delay:-3s;font-size:22px' }, '❄️'), h('span', { style: 'right:5%;top:96px;animation-delay:-1s;font-size:22px' }, '🎄')),
        h('div', { class: 'crew' }, mascotEl('siren'), mascotEl('bull'), mascotEl('globe')),
        h('div', { class: 'title', style: 'margin-top:6px' }, 'Bored of career talks?'), h('div', { class: 'title hl', style: 'font-size:clamp(30px,9.6vw,46px);margin-top:12px' }, 'Come play instead.'),
        h('p', {}, '6 quick games. 2 minutes each. Climb the live scoreboard on the big screen.')),
      form);
  }

  // ---------- home ----------
  function saveSeen() { LS.setItem('utsav_seen', JSON.stringify([...seenResults].slice(-200))); }
  async function refreshMe() { ME = await api('GET', 'api/me'); return ME; }

  async function homeScreen(fresh) {
    stopLoop();
    if (!ME) { try { await refreshMe(); } catch (e) { return registerScreen(PROFILE || {}); } }
    if (ME.activeMatch) { /* resume a running match */ return matchScreen(ME.activeMatch); }
    setPage(''); paintHome(fresh);
    let alive = true;
    const loop = async () => {
      while (alive) {
        await new Promise((r) => setTimeout(r, 5000));
        if (!alive) return;
        if (document.hidden) continue;
        try {
          const before = JSON.stringify(ME); await refreshMe();
          // Repaint only when something changed, and keep the player where they were on the page.
          if (JSON.stringify(ME) !== before && !document.querySelector('.scrim')) { keepScroll = true; try { paintHome(false); } finally { keepScroll = false; } }
          checkNewResults();
        } catch (e) { if (e.status === 401) { alive = false; ME = null; return registerScreen(PROFILE || {}); } /* otherwise keep trying */ }
      }
    };
    loop(); activeLoop = () => { alive = false; };
    checkNewResults();
  }

  function checkNewResults() {
    const fresh = ME.results.filter((r) => !seenResults.has(r.id));
    if (!fresh.length) return;
    for (const r of fresh) seenResults.add(r.id); saveSeen();
    const r = fresh[fresh.length - 1];
    if (r.mode === 'offline') offlineResultSheet(r);
  }

  function ringEl() {
    const pct = Math.round((ME.total / ME.maxTotal) * 100);
    return h('div', { class: 'ring', style: `--p:${pct}`, title: 'Your score: the average of the games you have played' }, h('i', {}, h('div', {}, ME.total, h('small', {}, '/ ' + ME.maxTotal))));
  }

  function paintHome(fresh) {
    const g = CFG.event.gift;
    const played = Object.keys(ME.best).length;
    const header = h('div', { class: 'row between mt' },
      h('div', {}, h('div', { class: 'small muted' }, fresh ? 'You are in! Welcome,' : 'Welcome back,'), h('div', { style: 'font-weight:800;font-size:26px;line-height:1.05' }, ME.player.name.split(' ')[0] + ' 👋')),
      ringEl());
    const codecard = h('div', { class: 'codecard mt' },
      h('div', {}, h('div', { class: 'lbl pix' }, 'Your player code'), h('div', { class: 'code' }, ME.player.code)),
      h('div', { class: 'small', style: 'text-align:right;max-width:140px;line-height:1.25;font-weight:700' }, 'Tell the host this code at any table game'));
    const rankline = h('div', { class: 'rankline' },
      h('div', { class: 'chip' }, ME.rank ? `🏅 Rank #${ME.rank} of ${ME.of}` : '🏅 Play a game to get ranked'),
      h('button', { class: 'chip', onclick: leaderboardSheet }, '📺 Scoreboard'),
      h('div', { class: 'chip' }, `🎮 ${played}/${CFG.games.length} played`));
    const grid = h('div', { class: 'grid mt' }, CFG.games.map((gm) => {
      const b = ME.best[gm.id];
      return h('button', { class: 'gcard' + (b !== undefined ? ' done' : ''), style: inkOn(gm), onclick: () => { sfx.tap(); gameSheet(gm); } },
        b !== undefined ? h('div', { class: 'badge' }, '✓ ' + b + '/100') : h('div', { class: 'badge' }, 'NEW'),
        gm.offline ? h('div', { class: 'badge tbl' }, 'TABLE') : null,
        mascotEl(gm.mascot), h('h3', {}, gm.name), h('div', { class: 'meta' }, `${gm.rounds} Qs · ${gm.minutes} min`));
    }));
    const locked = !ME.giftUnlocked;
    const santa = h('div', { class: 'santa mt2' + (locked ? ' locked' : '') }, h('div', { class: 'gift' }, '🎁'),
      h('div', {}, h('b', {}, g.title), h('span', {}, locked ? g.text : ME.player.giftClaimed ? 'Already collected. Merry Christmas! 🎄' : 'Unlocked! Show this screen at the SSEI stall to collect it.')),
    );
    screen(snow(), topbar(), header, codecard, rankline, h('div', { class: 'sect' }, '🎮 Pick your game'), h('div', { class: 'small', style: 'font-weight:800;margin:-4px 0 12px' }, '☝️ One try per game, so make it count!'), grid, santa,
      h('div', { class: 'center small muted mt2' }, 'Need help? Ask anyone at the SSEI stall, or call ', h('a', { class: 'link', href: 'tel:' + CFG.event.phone.replace(/\s/g, '') }, CFG.event.phone)),
      h('div', { class: 'center mt' }, h('button', { class: 'small muted', style: 'text-decoration:underline', onclick: () => { if (confirm('Switch to a different player on this phone?')) { fetch('api/logout', { method: 'POST' }).catch(() => {}); LS.removeItem('utsav_profile'); PROFILE = null; ME = null; seenResults = new Set(); saveSeen(); registerScreen(); } } }, 'Not you? Switch player')));
  }

  // ---------- sheets ----------
  function closeSheet() { document.querySelectorAll('.scrim').forEach((s) => s.remove()); }
  function sheet(color, ...kids) {
    closeSheet();
    const gx = CFG.games.find((g) => g.color === color);
    const s = h('div', { class: 'scrim', onclick: (e) => { if (e.target === s) closeSheet(); } }, h('div', { class: 'sheet', style: `--c:${color};--k:${gx ? gx.ink : '#14214F'}` }, h('div', { class: 'grab' }), kids));
    document.body.append(s); return s;
  }

  function gameSheet(gm) {
    const inQueue = ME.queue.includes(gm.id);
    const played = ME.best[gm.id] !== undefined;
    const bestTxt = null;
    const btns = [];
    if (played) btns.push(h('div', { class: 'card center' }, h('div', { class: 'small muted' }, 'You played this one'), h('div', { class: 'bigscore' }, ME.best[gm.id], h('small', {}, '/100')), h('div', { class: 'small' }, 'Each game counts once. Try another game to climb the board!'), h('button', { class: 'btn sm mt', onclick: closeSheet }, 'Pick another game')));
    else if (gm.online) {
      btns.push(h('button', { class: 'btn', onclick: () => withStory(gm, () => startMatch(gm, 'solo')) }, '▶ Play on my phone'));
      btns.push(h('button', { class: 'btn alt', onclick: () => friendSheet(gm) }, '🤝 Challenge a friend', h('span', { class: 'sub' }, 'Both play on your own phones')));
    }
    if (gm.offline && !played) {
      btns.push(inQueue
        ? h('div', { class: 'card center' }, h('div', { class: 'bigcode', style: 'font-size:44px' }, ME.player.code), h('div', { class: 'small' }, "You're in the queue! Go to the table and show this code to the host."),
          h('button', { class: 'small muted mt', style: 'text-decoration:underline', onclick: async () => { try { await api('POST', 'api/queue/leave', { game: gm.id }); await refreshMe(); gameSheet(gm); } catch (e) { toast(e.message); } } }, 'Leave the queue'))
        : h('button', { class: gm.online ? 'btn alt' : 'btn', onclick: async () => { try { await api('POST', 'api/queue/join', { game: gm.id }); await refreshMe(); sfx.good(); gameSheet(gm); } catch (e) { toast(e.message); } } }, '🪑 Play at the table', h('span', { class: 'sub' }, 'Join the queue, a host runs it live')));
    }
    if (!played && !gm.online && !gm.offline) btns.push(h('div', { class: 'card center muted' }, '🔒 This table is closed for the moment. Ask the team at the stall!'));
    sheet(gm.color, h('div', { class: 'sheethead', style: inkOn(gm) }, mascotEl(gm.mascot), h('h2', { class: 'center' }, gm.name)), h('p', { class: 'center', style: 'margin:12px 0 6px;font-size:16px;line-height:1.35;font-weight:700' }, gm.tagline),
      h('div', { class: 'facts' }, h('span', { class: 'chip' }, `⏱ ${gm.minutes} min`), h('span', { class: 'chip' }, `❓ ${gm.rounds} rounds`), h('span', { class: 'chip' }, '🎯 100 points'),
        gm.story ? h('button', { class: 'chip', style: 'background:var(--yellow)', onclick: () => { closeSheet(); comicScreen(gm, () => homeScreen()); } }, '📖 The story') : null),
      h('p', { class: 'center small muted', style: 'margin:0 0 12px' }, gm.how), h('div', { class: 'stack' }, btns));
  }

  function friendSheet(gm) {
    const input = h('input', { class: 'codeinput', inputmode: 'numeric', maxlength: 4, placeholder: '0000', 'aria-label': '4-digit match code' });
    const err = h('div', { class: 'err hide' });
    sheet(gm.color, h('h2', { class: 'center' }, 'Challenge a friend'), h('p', { class: 'center muted small' }, `${gm.name}: same questions, same time, two phones. You each get your own score.`),
      h('div', { class: 'stack mt' },
        h('button', { class: 'btn', onclick: () => withStory(gm, () => startMatch(gm, 'h2h')) }, '🎲 Start a match', h('span', { class: 'sub' }, 'You get a 4-digit code for your friend')),
        h('div', { class: 'center muted small' }, '— or have a code? —'), input, err,
        h('button', { class: 'btn alt', onclick: async () => {
          err.classList.add('hide');
          const code = input.value;
          if (!/^\d{4}$/.test(code)) { err.textContent = 'Enter the 4-digit code from your friend.'; err.classList.remove('hide'); buzz(80); return; }
          withStory(gm, async () => { try { const j = await api('POST', 'api/match/join', { code }); matchScreen(j.id); } catch (e) { toast(e.message); homeScreen(); } });
        } }, 'Join friend’s match')));
  }

  async function startMatch(gm, mode) {
    try { const j = await api('POST', 'api/match/create', { game: gm.id, mode }); closeSheet(); matchScreen(j.id); }
    catch (e) { toast(e.message); homeScreen(); }
  }

  async function leaderboardSheet() {
    let lb; try { lb = await api('GET', 'api/leaderboard?limit=12'); await refreshMe(); } catch (e) { return toast(e.message); }
    const rows = lb.top.map((r) => h('div', { class: 'lb-row' + (r.you ? ' me' : '') }, h('div', { class: 'r' }, '#' + r.rank), h('div', { class: 'grow' }, r.name), h('div', { class: 't' }, r.total)));
    sheet('#FDB827', h('h2', { class: 'center' }, '📺 Live scoreboard'), h('p', { class: 'center muted small' }, `Top players across all games. You are #${ME.rank || '-'} of ${lb.of}.`), rows.length ? rows : h('div', { class: 'card center muted' }, 'Nobody yet. Be the first!'),
      h('button', { class: 'btn alt mt', onclick: closeSheet }, 'Close'));
  }

  function offlineResultSheet(r) {
    const gm = gameOf(r.game); if (!gm) return;
    confetti(60); sfx.win();
    sheet(gm.color, h('div', { class: 'sheethead', style: inkOn(gm) }, mascotEl(gm.mascot), h('h2', { class: 'center' }, `${gm.name}`)), h('div', { class: 'final center mt' }, h('div', { class: 'big' }, r.score, h('small', {}, ' /100'))),
      h('p', { class: 'center muted' }, 'The host just added this to your score.'), revealCard(gm), h('button', { class: 'btn mt', onclick: () => { closeSheet(); refreshMe().then(() => paintHome(false)); } }, 'Awesome!'));
  }

  function revealCard(gm) {
    return h('div', { class: 'reveal', style: `--c:${gm.color}` }, h('div', { class: 'k pix' }, 'Why this game?'), h('p', {}, gm.revealLine),
      h('div', { class: 'stack' },
        h('a', { class: 'btn sm', href: `https://wa.me/${CFG.event.whatsapp}?text=${encodeURIComponent('Hi SSEI, I played ' + gm.name + ' at Career Utsav and want to know more.')}`, target: '_blank', rel: 'noopener' }, '💬 Chat with SSEI on WhatsApp'),
        h('a', { class: 'btn sm alt', href: 'tel:' + CFG.event.phone.replace(/\s/g, '') }, '📞 ' + CFG.event.phone)));
  }

  // ---------- comic-strip story intro ----------
  function withStory(gm, go) {
    closeSheet();
    const key = 'utsav_story_' + gm.id;
    if (!gm.story || LS.getItem(key)) return go();
    LS.setItem(key, '1'); comicScreen(gm, go);
  }
  function comicScreen(gm, done) {
    stopLoop(); setPage(''); let fired = false; let shown = 0; let timer = 0;
    const finish = () => { if (fired) return; fired = true; clearTimeout(timer); done(); };
    const bgs = [gm.color, '#FFE08A', '#BFE9F7', '#F6A38B']; const n = gm.story.length;
    const panels = gm.story.map((p, i) => h('div', { class: 'panel' + (i === 0 || i === n - 1 ? ' w' : ''), 'data-fx': p.fx || null, style: `--pb:${p.bg || bgs[i % 4]}` },
      h('div', { class: 'art' }, (p.art || []).map((a) => h('span', { style: `left:${a.x}%;top:${a.y}%;font-size:${a.s}px` }, h('b', { 'data-a': a.a }, a.e)))),
      p.m ? h('div', { class: 'pm' }, mascotEl(p.m)) : null,
      h('div', { class: 'cap' }, p.cap), p.say ? h('div', { class: 'say' }, p.say) : null));
    const foot = h('div', { class: 'comic-foot hide' }, h('button', { class: 'btn', onclick: finish }, "Let's go! 🚀"));
    function next() {
      clearTimeout(timer); if (shown >= n) return;
      const el = panels[shown]; el.classList.add('in'); const fx = gm.story[shown].fx; shown++;
      if (fx === 'quake') { buzz([80, 40, 80]); beep(70, .5, 'sawtooth', .12); } else if (fx === 'alarm') { buzz(60); beep(880, .15, 'square', .05); } else sfx.tap();
      if (shown < n) timer = setTimeout(next, 750); else foot.classList.remove('hide');
    }
    screen(snow(), h('div', { class: 'comic-wrap', onclick: next },
      h('div', { class: 'comic-head' }, h('h1', {}, '📖 ' + gm.name), h('button', { class: 'chip', onclick: (e) => { e.stopPropagation(); finish(); } }, 'Skip →')),
      h('div', { class: 'comic' }, panels), foot));
    timer = setTimeout(next, 120);
    activeLoop = () => { clearTimeout(timer); };
  }

  // ---------- match ----------
  function matchScreen(id) {
    stopLoop();
    let v = null; let alive = true; let sig = ''; let skew = 0; let raf = 0; let lastPhase = null; let timerEl = null; let cdEl = null;
    let busy = false; let relTimer = 0; let peel = null; const sl = { q: -1, t: 500 };

    const gm = () => gameOf(v.game);
    async function poll() {
      let fails = 0;
      while (alive) {
        if (document.hidden) { await new Promise((r) => setTimeout(r, 1000)); continue; } // nothing to watch: no requests
        try { const nv = await api('GET', 'api/match/' + id); fails = 0; if (!alive) return; apply(nv); } catch (e) {
          if (e.status === 404 || e.status === 403 || e.status === 401) { alive = false; ME = null; return homeScreen(); }
          fails++;
        }
        if (v && (v.phase === 'done' || v.phase === 'abandoned')) return; // final: nothing more will change
        await new Promise((r) => setTimeout(r, fails ? Math.min(8000, 700 * 2 ** fails) : v && v.phase === 'ask' ? 900 : 700));
      }
    }
    function apply(nv) {
      skew = nv.serverNow - Date.now();
      const prev = v; v = nv;
      const s = [v.phase, v.qIndex, v.you && v.you.answered, v.opp && v.opp.answered, v.reveal && v.reveal.iAmReady, v.reveal && v.reveal.oppReady, v.bonus && v.bonus.youIn, v.bonus && v.bonus.oppIn, v.matchCode, v.mode].join('|');
      if (s === sig) return;
      sig = s;
      if (!prev) setPage(gm().color);
      const akey = v.phase + ':' + v.qIndex;
      if (akey !== ambKey) {
        ambKey = akey;
        if (v.phase === 'ask' && v.q) ambient(v.q.fx || null);
        else if (v.phase === 'reveal') revealAmbient();
        else ambStop();
      }
      if (v.phase === 'reveal' && (!prev || prev.phase !== 'reveal' || prev.qIndex !== v.qIndex)) revealFx();
      if (v.phase === 'done' && (!prev || prev.phase !== 'done')) { finalFx(); }
      if (v.phase === 'countdown' && (!prev || prev.phase !== 'countdown')) sfx.tap();
      lastPhase = v.phase;
      draw();
    }
    function revealAmbient() {
      const r = v.reveal; const q = v.q; if (!r || !q) return ambStop();
      if (q.kind === 'binary') return ambient(r.best === 0 ? 'rise:🚀' : 'crash');
      if (r.mine.pts > 0) return ambient('burst:' + ({ prices: '🪙', emoji: '⭐', crisis: '🎄', wild: '✨', brands: '⭐' }[v.game] || '⭐'));
      ambStop();
    }
    function revealFx() {
      const m = v.reveal.mine; const q = gm();
      if (m.pts > 0) { sfx.good(); buzz(30); popText('+' + m.pts); if (m.pts >= (v.max || 10)) confetti(30); } else { sfx.bad(); buzz([60, 40, 60]); popText(m.timeout ? "TIME'S UP" : '0', true); }
    }
    async function finalFx() {
      const f = v.final; const pct = f.you.score;
      if (f.result === 'won' || pct >= 60) { confetti(160); sfx.win(); } else sfx.tap();
      try { await refreshMe(); for (const r of ME.results) seenResults.add(r.id); saveSeen(); } catch (e) { /* ignore */ }
    }
    async function act(path, body) {
      if (busy) return; busy = true;
      try { apply(await api('POST', `api/match/${id}/${path}`, body)); } catch (e) {
        toast(e.message);
        // The answer didn't reach the server: take back "Locked in" so they can answer again.
        if (path === 'answer' && v && v.you && v.qIndex === body.q && v.phase === 'ask') { v.you.answered = false; v.you.choice = null; sig = ''; draw(); }
      } finally { busy = false; }
    }

    function bar() {
      const g = gm(); const dots = [];
      for (let i = 0; i < v.rounds; i++) dots.push(h('i', { class: i < v.qIndex || (v.phase === 'reveal' && i === v.qIndex) ? 'done' : i === v.qIndex ? 'now' : '' }));
      const head = h('div', { class: 'mbar' }, h('button', { class: 'chip', 'aria-label': 'Quit', onclick: () => { if (confirm('Quit this game? If you already answered something, your score so far counts and you cannot play this game again.')) { alive = false; cancelAnimationFrame(raf); clearInterval(relTimer); api('POST', `api/match/${id}/quit`, {}).catch(() => {}); ME = null; homeScreen(); } } }, '✕'),
        h('div', { class: 'dots' }, dots), h('div', { class: 'score' }, (v.you ? v.you.score : 0)));
      const out = [head];
      if (v.opp) out.push(h('div', { class: 'vs' },
        h('div', { class: 'p you' }, h('span', {}, 'You'), v.phase === 'ask' ? h('span', { class: 'lock' + (v.you.answered ? ' in' : '') }, v.you.answered ? 'LOCKED' : '...') : h('b', {}, v.you.score)),
        h('div', { class: 'p' }, h('span', {}, v.opp.name), v.phase === 'ask' ? h('span', { class: 'lock' + (v.opp.answered ? ' in' : '') }, v.opp.answered ? 'LOCKED' : '...') : h('b', {}, v.opp.score))));
      return out;
    }
    function timerBar() {
      timerEl = h('i'); const t = h('div', { class: 'timer' }, timerEl);
      cancelAnimationFrame(raf);
      const loop = () => {
        if (!alive) return;
        if (v.phase === 'ask' || v.phase === 'bonus') {
          const left = v.deadline - (Date.now() + skew); const total = v.phase === 'bonus' ? 25000 : v.limitMs;
          const f = Math.max(0, Math.min(1, left / total)); timerEl.style.transform = `scaleX(${f})`; t.classList.toggle('low', f < 0.25);
        }
        if (peel && v.phase === 'ask') {
          const f = Math.max(0, Math.min(1, (Date.now() + skew - v.qStart) / v.limitMs)); const n = Math.floor(Math.min(1, f / 0.7) * 16);
          for (let i = 0; i < n; i++) peel.tiles[peel.order[i]].classList.add('off');
        }
        if (v.phase === 'countdown' && cdEl) { const n = Math.ceil((v.startsAt - (Date.now() + skew)) / 1000); const txt = n > 0 ? String(n) : 'GO!'; if (cdEl.textContent !== txt) { cdEl.textContent = txt; txt === 'GO!' ? sfx.go() : sfx.tick(); } }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      return t;
    }

    function swipeAttach(card, commit) {
      let sx = 0; let dx = 0; let drag = false;
      card.addEventListener('pointerdown', (e) => { drag = true; sx = e.clientX; try { card.setPointerCapture(e.pointerId); } catch (x) { /* ok */ } card.style.transition = 'none'; });
      card.addEventListener('pointermove', (e) => { if (!drag) return; dx = e.clientX - sx; card.style.transform = `translateX(${dx}px) rotate(${dx / 14}deg)`; card.style.setProperty('--yes', Math.max(0, Math.min(1, dx / 80))); card.style.setProperty('--no', Math.max(0, Math.min(1, -dx / 80))); });
      const end = () => { if (!drag) return; drag = false; card.style.transition = ''; if (dx > 80) commit(0); else if (dx < -80) commit(1); else { card.style.transform = ''; card.style.setProperty('--yes', 0); card.style.setProperty('--no', 0); } dx = 0; };
      card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
    }

    function qBody(reveal) {
      const g = gm(); const q = v.q; const r = v.reveal;
      const kind = q.kind;
      const mineC = r ? r.mine.choice : v.you.choice; const theirC = r && r.theirs ? r.theirs.choice : null;
      const onPick = (k) => { if (reveal || v.you.answered || busy) return; sfx.tap(); buzz(15); v.you.answered = true; v.you.choice = k; act('answer', { q: v.qIndex, choice: k }); draw(true, k); };
      const cls = (k) => {
        if (!reveal) return v.you.choice === k ? ' sel' : (v.you.answered ? ' dim' : '');
        return k === r.best ? ' best' : (k === mineC ? ' wrong' : ' dim');
      };
      const tags = (k) => {
        if (!reveal) return null;
        const t = [];
        if (r.points) t.push(h('span', { class: 'tag ' + (r.points[k] > 0 ? 'pts' : 'zero') }, '+' + r.points[k]));
        if (mineC === k) t.push(h('span', { class: 'tag you' }, 'YOU'));
        if (theirC === k) t.push(h('span', { class: 'tag' }, v.opp.name.split(' ')[0].toUpperCase().slice(0, 7)));
        return t.length ? h('div', { class: 'tags' }, t) : null;
      };
      peel = null;
      let hero; let list;
      if (kind === 'binary') {
        hero = h('div', { class: 'qhero' }, h('div', { class: 'company' }, q.emoji + '  ' + q.company), h('div', { class: 'news' }, q.text));
        const mk = (o, c, em) => h('button', { class: 'bbtn ' + c + cls(o.k), onclick: () => onPick(o.k) }, h('span', { class: 'em' }, em), o.label, h('small', {}, o.sub));
        list = h('div', { class: 'binary' }, mk(q.options[0], 'buy', '🚀'), mk(q.options[1], 'sell', '📉'));
        if (reveal) {
          const up = r.best === 0; const pts = up ? '4,70 30,58 52,62 80,36 110,40 150,12' : '4,12 34,30 56,24 90,56 120,52 150,78';
          list.append(h('div', { style: 'grid-column:1/3', html: `<svg class="chart" viewBox="0 0 154 90" preserveAspectRatio="none"><polyline points="${pts}" stroke="${up ? '#12A663' : '#EF4B3A'}"/></svg>` }));
        }
      } else if (kind === 'emoji') {
        hero = h('div', { class: 'qhero' }, h('div', { class: 'emojis' }, q.emojis.split(/\s+/).filter(Boolean).map((e, i) => h('span', { style: `animation-delay:${i * 0.18}s` }, e + ' '))), h('p', { class: 'small muted' }, 'What is it?'));
        list = h('div', { class: 'opts two' }, q.options.map((o) => h('button', { class: 'opt' + cls(o.k), onclick: () => onPick(o.k) }, h('span', {}, o.label), tags(o.k))));
      } else if (kind === 'logo') {
        const box = h('div', { class: 'logobox' }, h('div', { class: 'logoart', html: q.art }));
        if (!reveal && !v.you.answered) {
          const cols = ['#EF4B3A', '#FDB827', '#18B4E8', '#12A663', '#F59CB8', '#6A5CD6'];
          const order = Array.from({ length: 16 }, (_, i) => (i * 7 + v.qIndex * 3) % 16);
          const tiles = Array.from({ length: 16 }, (_, i) => h('div', { class: 'tile', style: `background:${cols[(i + (i >> 2)) % 6]}`, onclick: (e) => e.currentTarget.classList.add('off') }, '✦'));
          box.append(h('div', { class: 'tiles' }, tiles)); peel = { tiles, order };
        }
        hero = h('div', { class: 'qhero' }, h('div', { class: 'logohint' }, reveal ? '' : 'Which brand is hiding? Tap a sticker to peel it!'), box);
        list = h('div', { class: 'opts two' }, q.options.map((o) => h('button', { class: 'opt' + cls(o.k), onclick: () => onPick(o.k) }, h('span', {}, o.label), tags(o.k))));
      } else if (kind === 'swipe') {
        if (!reveal && !v.you.answered) {
          const card = h('div', { class: 'scard' }, h('div', { class: 'stamp yes' }, 'TRUE ✅'), h('div', { class: 'stamp no' }, 'CAP 🧢'), h('div', { class: 'big' }, q.emoji), h('p', { class: 'ctext' }, q.text));
          let done = false; const commit = (k) => { if (done) return; done = true; card.style.transition = ''; card.classList.add(k === 0 ? 'flyR' : 'flyL'); setTimeout(() => onPick(k), 170); };
          swipeAttach(card, commit);
          hero = h('div', { class: 'swipearea' }, card, h('div', { class: 'swhint' }, '← swipe left = CAP · swipe right = TRUE →'));
          list = h('div', { class: 'binary' }, h('button', { class: 'bbtn sell sm', onclick: () => commit(1) }, h('span', { class: 'em' }, '🧢'), 'CAP', h('small', {}, 'It’s a lie')), h('button', { class: 'bbtn buy sm', onclick: () => commit(0) }, h('span', { class: 'em' }, '✅'), 'TRUE', h('small', {}, 'It’s real')));
        } else if (!reveal) {
          hero = h('div', { class: 'qhero' }, h('div', { class: 'big' }, q.emoji), h('p', {}, q.text));
        } else {
          const right = r.mine.pts > 0;
          hero = h('div', { class: 'qhero' }, h('div', { class: 'big' }, right ? '🎉' : '😬'), h('p', { style: 'font-weight:800' }, q.text), h('div', { class: 'ask', style: `background:${r.best === 0 ? 'var(--green)' : 'var(--red)'};color:#fff` }, r.best === 0 ? 'IT WAS TRUE ✅' : 'IT WAS CAP 🧢'), h('p', { class: 'small', style: 'margin-top:8px' }, right ? 'You called it!' : r.mine.timeout ? 'Too slow!' : 'Oops, not this time.'));
        }
      } else if (kind === 'slider') {
        const mn = q.min; const mx = q.max; const lnR = Math.log(mx / mn);
        const toVal = (t) => { const x = mn * Math.exp(lnR * t / 1000); const mag = Math.pow(10, Math.floor(Math.log10(x)) - 1); return Math.max(1, Math.round(Math.round(x / mag) * mag)); };
        const pos = (val) => Math.max(0, Math.min(100, (Math.log(Math.max(val, mn) / mn) / lnR) * 100));
        if (sl.q !== v.qIndex) { sl.q = v.qIndex; sl.t = 500; }
        const head = [h('div', { class: 'big' }, q.emoji), h('h2', {}, q.title), h('p', {}, `in ${q.flag} ${q.country}`)];
        if (!reveal && !v.you.answered) {
          const out = h('div', { class: 'bigval' }, '₹' + fmt(toVal(sl.t)));
          const range = h('input', { type: 'range', class: 'slider', min: 0, max: 1000, value: sl.t, 'aria-label': 'Your price guess in rupees', oninput: (e) => { sl.t = +e.target.value; out.textContent = '₹' + fmt(toVal(sl.t)); } });
          hero = h('div', { class: 'qhero' }, head, h('div', { class: 'ask' }, 'GUESS THE PRICE IN ₹'), out, range, h('div', { class: 'row between small', style: 'font-weight:800' }, h('span', {}, '₹' + fmt(mn)), h('span', {}, '₹' + fmt(mx))));
          list = h('button', { class: 'btn mt', onclick: () => onPick(toVal(sl.t)) }, 'Lock it in 🔒');
        } else if (!reveal) {
          hero = h('div', { class: 'qhero' }, head, h('div', { class: 'bigval' }, '₹' + fmt(Number(v.you.choice))));
        } else {
          const guess = Number(mineC);
          hero = h('div', { class: 'qhero' }, head,
            h('div', { class: 'bigval' }, r.truthText), r.local ? h('div', { class: 'small muted' }, 'that is ' + r.local + ' locally') : null,
            h('div', { class: 'nline' }, h('div', { class: 'pin truth', style: `left:${pos(r.truth)}%` }, '📍'), Number.isFinite(guess) && !r.mine.timeout ? h('div', { class: 'pin me', style: `left:${pos(guess)}%` }, '🙋') : null),
            h('p', { class: 'small' }, r.mine.timeout ? 'No guess in time.' : `Your guess: ₹${fmt(guess)}`));
        }
      } else {
        hero = h('div', { class: 'qhero' }, h('div', { class: 'big' }, q.emoji), h('h2', {}, q.title), q.text ? h('p', {}, q.text) : null);
        list = h('div', { class: 'opts icons' }, q.options.map((o) => h('button', { class: 'opt ic' + cls(o.k), onclick: () => onPick(o.k) }, h('span', { class: 'fl' }, o.flag), h('span', { class: 'lb' }, o.label), tags(o.k))));
      }
      const out = [hero, list];
      if (reveal) {
        if (r.answer) out.push(h('div', { class: 'why' }, h('b', { class: 'pix' }, 'Answer'), h('span', { style: 'font-size:20px;font-weight:800' }, r.answer), r.fact ? h('div', { class: 'small muted', style: 'margin-top:4px' }, r.fact) : null));
        if (r.why) out.push(h('div', { class: 'why' }, h('b', { class: 'pix' }, 'Why'), r.why));
        out.push(nextButton());
      } else if (v.you.answered) {
        out.push(h('div', { class: 'center muted mt pulse' }, v.opp ? (v.opp.answered ? 'Both locked in…' : `Locked in! Waiting for ${v.opp.name.split(' ')[0]}…`) : 'Locked in…'));
      }
      return out;
    }
    function nextButton() {
      const r = v.reveal;
      if (v.opp || r.revealMs) {
        let left = Math.max(0, Math.ceil((r.revealAt + r.revealMs - (Date.now() + skew)) / 1000));
        const b = h('button', { class: 'btn mt', disabled: r.iAmReady, onclick: () => act('ready', {}) }, r.iAmReady && v.opp ? `Waiting for ${v.opp.name.split(' ')[0]}…` : (r.last ? 'See results →' : 'Next →'), h('span', { class: 'sub' }, `auto in ${left}s`));
        return b;
      }
      return h('button', { class: 'btn mt', onclick: () => act('ready', {}) }, r.last ? 'See my score 🎉' : 'Next →');
    }

    function draw(soft, pickedK) {
      if (!v) return;
      const g = gm();
      clearInterval(relTimer);
      let body;
      if (v.phase === 'lobby') {
        body = [h('div', { class: 'center mt2' }, mascotEl(g.mascot, 'm'), h('h2', { style: 'margin:8px 0 0' }, g.name), h('p', { class: 'muted' }, 'Tell your friend to tap "Challenge a friend", then "Join friend’s match", and enter this code:'), h('div', { class: 'bigcode' }, v.matchCode), h('div', { class: 'muted pulse' }, 'Waiting for your friend…')),
          h('div', { class: 'stack mt2' }, h('button', { class: 'btn alt', onclick: () => act('solo', {}) }, 'Friend not here? Play solo instead'),
            h('button', { class: 'small muted', style: 'text-decoration:underline', onclick: () => { alive = false; cancelAnimationFrame(raf); homeScreen(); } }, 'Cancel'))];
      } else if (v.phase === 'countdown') {
        cdEl = h('div', { class: 'n' }, '3');
        body = [h('div', { class: 'countdown' }, h('div', {}, mascotEl(g.mascot, 'm'), h('div', { class: 'pix', style: 'margin:10px 0 4px;font-size:18px' }, g.name), v.opp ? h('div', { class: 'chip' }, 'vs ' + v.opp.name) : null, cdEl, timerBar()))];
      } else if (v.phase === 'ask') {
        body = [...bar(), timerBar(), qBody(false)];
      } else if (v.phase === 'reveal') {
        body = [...bar(), qBody(true)];
        if (v.opp || v.reveal.revealMs) relTimer = setInterval(() => { const b = $app.querySelector('.btn.mt .sub'); if (!alive || v.phase !== 'reveal' || !b) return; const r = v.reveal; b.textContent = `auto in ${Math.max(0, Math.ceil((r.revealAt + r.revealMs - (Date.now() + skew)) / 1000))}s`; }, 500);
      } else if (v.phase === 'bonus' || v.phase === 'bonus_reveal') {
        body = bonusView();
      } else if (v.phase === 'done') {
        body = finalView();
      } else {
        body = [h('div', { class: 'center mt2' }, h('h2', {}, 'This match ended'), h('button', { class: 'btn mt', onclick: () => { alive = false; homeScreen(); } }, 'Back to games'))];
      }
      const keepScroll = soft ? window.scrollY : 0;
      screen(h('div', { class: 'mscreen', 'data-g': g.id, style: `--c:${g.color};--k:${g.ink}` }, body)); if (soft) window.scrollTo(0, keepScroll);
    }

    function bonusView() {
      const b = v.bonus; const g = gm();
      if (v.phase === 'bonus') {
        const input = h('input', { class: 'codeinput', style: 'font-size:34px;letter-spacing:.05em', inputmode: 'numeric', placeholder: '₹', 'aria-label': 'Your guess in rupees' });
        return [timerBar(), h('div', { class: 'qhero mt' }, h('div', { class: 'big' }, b.emoji), h('h2', {}, '⚔️ Tie-breaker!'), h('p', {}, b.text)),
          b.youIn ? h('div', { class: 'center muted pulse mt' }, 'Locked in! Waiting for ' + v.opp.name.split(' ')[0] + '…') : h('div', { class: 'stack mt' }, input, h('button', { class: 'btn', onclick: () => { if (input.value) act('answer', { q: -1, choice: input.value }); } }, 'Lock in my guess'))];
      }
      const rv = b.reveal;
      return [h('div', { class: 'qhero mt2' }, h('div', { class: 'big' }, b.emoji), h('h2', {}, 'Real price: ≈ ₹' + fmt(rv.truth)), h('p', {}, `You guessed ${rv.you === null ? 'nothing' : '₹' + fmt(rv.you)}. ${v.opp.name} guessed ${rv.opp === null ? 'nothing' : '₹' + fmt(rv.opp)}.`)), h('div', { class: 'center muted pulse' }, 'Working out the winner…')];
    }

    function finalView() {
      const f = v.final; const g = gm(); const pct = f.you.score;
      const quip = pct >= 90 ? 'Absolute cinema. 🎬' : pct >= 70 ? 'Blockbuster performance! 🍿' : pct >= 40 ? 'Solid score! Now try another game. 🎞️' : 'Tough one! Other games are waiting. 💪';
      const head = f.result === 'won' ? '🏆 You won!' : f.result === 'lost' ? `${f.opp.name.split(' ')[0]} took this one` : f.result === 'tie' ? '🤝 It’s a tie!' : quip;
      const scoreEl = h('div', { class: 'big' }, '0', h('small', {}, ' /100'));
      let n = 0; const target = f.you.score; const tm = setInterval(() => { n = Math.min(target, n + Math.max(1, Math.round(target / 22))); scoreEl.firstChild.textContent = n; if (n >= target) clearInterval(tm); }, 35);
      return [h('div', { class: 'final center mt' }, mascotEl(g.mascot, 'm'), h('div', { class: 'pix', style: 'margin-top:6px;font-size:16px' }, g.name), scoreEl,
        h('div', { class: 'verdict' }, head),
        f.opp ? h('div', { class: 'muted' }, `${f.opp.name}: ${f.opp.score}/100`) : null, f.tieNote ? h('div', { class: 'small muted' }, f.tieNote) : null,
        h('div', { class: 'bd' }, f.you.breakdown.map((b) => h('i', { class: b.pts >= b.max ? 'full' : b.pts > 0 ? 'part' : '' }, b.pts >= b.max ? '✓' : b.pts > 0 ? '~' : '✕'))),
        h('div', { class: 'rankline' }, h('div', { class: 'chip' }, `🏅 Rank #${f.rank} of ${f.of}`), h('div', { class: 'chip' }, `Your average: ${f.total}`), f.best !== undefined ? h('div', { class: 'chip' }, `Best here: ${f.best}`) : null)),
        revealCard(g),
        h('div', { class: 'stack mt2' },
          h('button', { class: 'btn', onclick: () => { alive = false; cancelAnimationFrame(raf); homeScreen(); } }, 'Next game 🎮'),
          h('button', { class: 'btn alt', onclick: leaderboardSheet }, '📺 See the scoreboard'))];
    }

    screen(h('div', { class: 'center mt2 muted pulse' }, 'Loading…'));
    poll();
    activeLoop = () => { alive = false; cancelAnimationFrame(raf); clearInterval(relTimer); };
  }

  // ---------- boot ----------
  async function boot() {
    try { CFG = await fetch('api/config').then((r) => r.json()); } catch (e) { screen(h('div', { class: 'card center mt2' }, 'Can’t reach the game server. Please check your internet and refresh.')); return; }
    garland();
    // Signed up on the home page? The site's cookie signs them in here.
    try { await refreshMe(); } catch (e) { return registerScreen(PROFILE || {}); }
    homeScreen();
  }
  boot();
})();
