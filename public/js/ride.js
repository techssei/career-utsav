import { $, h } from './common.js';
import { calm, wait, snow } from './fx.js';

// Santa's team flies out of the opened present, then back across the night sky. Each digit of the
// play code drops out of the sack behind him, and at the end they land on the gift tag.
const CLIMB = 1500; // ms, out of the present and off the screen
const CROSS = 2700; // ms, back across the sky

/** A cubic curve measured by distance, so everyone in the team can follow the same line. */
function track(p0, p1, p2, p3) {
  const pts = [];
  let length = 0;
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const u = 1 - t;
    const at = (k) => u ** 3 * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t ** 3 * p3[k];
    const p = { x: at(0), y: at(1) };
    if (i) length += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
    pts.push({ ...p, s: length });
  }
  return {
    length,
    pts,
    at(s) { // runs straight on past either end
      let i = pts.findIndex((p) => p.s >= s);
      if (i === -1) i = pts.length - 1;
      i = Math.max(1, i);
      const a = pts[i - 1];
      const b = pts[i];
      const k = (s - a.s) / (b.s - a.s);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }
  };
}

/** One member of the team. `ax, ay` is the point of the drawing that follows the track. */
function member(svg, width, [vx, vy, vw, vh], ax, ay) {
  const k = width / vw;
  const ox = (ax - vx) * k;
  const oy = (ay - vy) * k;
  Object.assign(svg.style, { width: `${width}px`, height: `${vh * k}px`, transformOrigin: `${ox}px ${oy}px`, visibility: 'hidden' });
  let now = null;
  return {
    svg,
    width,
    place(p, scale) {
      now = p && { ...p, scale };
      svg.style.visibility = p ? 'visible' : 'hidden';
      if (p) svg.style.transform = `translate(${p.x - ox}px, ${p.y - oy}px) rotate(${p.angle}rad) scale(${scale})`;
    },
    /** Where a point of the drawing is on the screen. */
    point(x, y) {
      if (!now) return null;
      const dx = (x - ax) * k * now.scale;
      const dy = (y - ay) * k * now.scale;
      return { x: now.x + dx * Math.cos(now.angle) - dy * Math.sin(now.angle), y: now.y + dx * Math.sin(now.angle) + dy * Math.cos(now.angle) };
    }
  };
}

/**
 * Plays the ride from `box`. `show` must put the finished page in place; it is called once, hidden
 * behind the sky, whether the ride is watched, skipped or turned off.
 */
export async function ride(box, code, show) {
  if (calm) { show(); return; }
  const W = innerWidth;
  const H = innerHeight;
  const art = $('#ride-art').content;
  const sky = h('div', { class: 'sky' }, h('p', { class: 'skip' }, 'Tap to skip'));
  const canvas = h('canvas');
  const digits = [...code].map((d) => h('b', { class: 'digit' }, d));
  const stage = h('div', { class: 'ride', 'aria-hidden': 'true' }, sky, canvas, ...digits);

  const size = Math.min(W * 0.46, 290);
  const copy = (name) => { const el = art.querySelector(name).cloneNode(true); stage.append(el); return el; };
  const sleigh = member(copy('.sleigh'), size, [0, 0, 260, 200], 130, 130);
  const deer = Array.from({ length: W < 640 ? 2 : 3 }, () => member(copy('.deer'), size * 0.6, [0, -30, 150, 160], 70, 66));
  deer.at(-1).svg.classList.add('leader');
  const gap = (i) => size * (0.92 + 0.6 * i); // how far ahead of the sleigh each reindeer runs
  const team = gap(deer.length - 1) + size;
  document.body.append(stage);
  snow(sky);

  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const c = canvas.getContext('2d');
  c.scale(dpr, dpr);

  const b = box.getBoundingClientRect();
  const from = { x: b.left + b.width / 2, y: Math.max(40, Math.min(H - 40, b.top)) };
  const climb = track([from.x, from.y], [from.x, from.y - H * 0.5], [from.x + W * 0.05, H * 0.16], [W + 20, H * 0.14]);
  const cross = track([0, H * 0.56], [W * 0.3, H * 0.64], [W * 0.62, H * 0.42], [W, H * 0.36]);

  // The digits hang in the sky along the line he flew.
  const step = Math.min(W * 0.21, 170);
  const spots = digits.map((el, i) => {
    const x = W / 2 + (i - (digits.length - 1) / 2) * step;
    return { el, x, y: cross.pts.find((p) => p.x >= x).y, out: false };
  });
  const dust = [];
  let skipped = false;
  const skip = () => { skipped = true; };
  stage.addEventListener('click', skip);
  addEventListener('keydown', skip);

  function fly(path, s, scaleAt, t) {
    const put = (m, at, n) => {
      if (path === climb && at < 0) { m.place(null); return; } // still in the present
      const p = path.at(at);
      m.place({ ...p, y: p.y + Math.sin(t / 130 + n) * 4 }, scaleAt(at));
    };
    const k = scaleAt(s);
    put(sleigh, s, 0);
    deer.forEach((d, i) => put(d, s + gap(i) * k, i + 1));
  }

  function drop(spot) {
    spot.out = true;
    const sack = sleigh.point(30, 110);
    const to = `translate(${spot.x}px, ${spot.y}px) translate(-50%, -50%)`;
    spot.el.style.transform = to;
    spot.el.style.opacity = 1;
    spot.el.animate([
      { transform: `translate(${sack.x}px, ${sack.y}px) translate(-50%, -50%) rotate(-50deg) scale(.15)`, opacity: 0 },
      { opacity: 1, offset: 0.25 },
      { transform: `${to} rotate(0deg) scale(1)`, opacity: 1 }
    ], { duration: 650, easing: 'cubic-bezier(.2, 1.5, .4, 1)' });
    for (let i = 0; i < 16; i++) sparkle(spot, 130);
  }

  function sparkle(p, speed, scale = 1) {
    const a = Math.random() * 6.3;
    const v = Math.random() * speed;
    dust.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: (1 + Math.random() * 2.6) * scale, age: 0, life: 0.6 + Math.random() * 0.9, gold: Math.random() < 0.7 });
  }

  function paint(dt, glow) {
    c.clearRect(0, 0, W, H);
    if (glow > 0) { // light from inside the present
      const g = c.createRadialGradient(from.x, from.y, 0, from.x, from.y, 190);
      g.addColorStop(0, `rgba(255,226,140,${0.85 * glow})`);
      g.addColorStop(1, 'rgba(255,226,140,0)');
      c.fillStyle = g;
      c.fillRect(from.x - 190, from.y - 190, 380, 380);
    }
    for (let i = dust.length - 1; i >= 0; i--) {
      const d = dust[i];
      d.age += dt;
      if (d.age > d.life) { dust.splice(i, 1); continue; }
      d.vy += 40 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      c.globalAlpha = 1 - d.age / d.life;
      c.fillStyle = d.gold ? '#f0cb66' : '#fff';
      c.beginPath();
      c.arc(d.x, d.y, d.r, 0, 6.3);
      c.fill();
    }
    c.globalAlpha = 1;
    c.strokeStyle = '#f0cb66';
    c.lineWidth = 2;
    let a = sleigh.point(196, 93);
    for (const d of deer) {
      const z = d.point(103, 51);
      if (a && z) {
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.quadraticCurveTo((a.x + z.x) / 2, (a.y + z.y) / 2 + size * 0.05, z.x, z.y);
        c.stroke();
      }
      a = z;
    }
  }

  sky.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 800, delay: 450, fill: 'both', easing: 'ease-in-out' });
  await new Promise((done) => {
    const start = performance.now();
    let last = start;
    requestAnimationFrame(function frame(now) {
      const t = Math.max(0, now - start);
      const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
      last = now;
      if (skipped || t > CLIMB + CROSS) { done(); return; }
      if (t < CLIMB) {
        // Reindeer first: the sleigh starts inside the present, further back on the line.
        const lead = size * 0.35;
        const s = -lead + (climb.length + size + lead) * (t / CLIMB) ** 1.7;
        fly(climb, s, (at) => 0.12 + 0.78 * Math.min(1, Math.max(0, at / (climb.length * 0.75))), t);
      } else {
        const k = (t - CLIMB) / CROSS;
        fly(cross, -team + (cross.length + team + size) * k, () => 1, t);
        for (const spot of spots) if (!spot.out && sleigh.point(10, 110).x > spot.x) drop(spot);
      }
      const back = sleigh.point(20, 170);
      if (back) for (let i = 0; i < 4; i++) sparkle(back, 34, t < CLIMB ? 0.8 : 1);
      paint(dt, 1 - t / 1100);
      requestAnimationFrame(frame);
    });
  });
  removeEventListener('keydown', skip);

  const slot = $('#code');
  if (!skipped) await wait(350);
  slot.style.opacity = 0;
  try {
    show();
    if (!skipped) {
      // Measure where each digit belongs on the tag, then send the flying ones there.
      const text = slot.firstChild;
      const colour = getComputedStyle(slot).color;
      stage.classList.add('landing');
      const landings = spots.map((spot, i) => {
        const r = document.createRange();
        r.setStart(text, i);
        r.setEnd(text, i + 1);
        const box = r.getBoundingClientRect();
        return spot.el.animate([
          { color: colour, transform: `translate(${box.left + box.width / 2}px, ${box.top + box.height / 2}px) translate(-50%, -50%)` }
        ], { duration: 650, delay: i * 70, fill: 'forwards', easing: 'cubic-bezier(.5, 0, .3, 1)' }).finished;
      });
      sky.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 650, fill: 'forwards' });
      canvas.remove();
      await Promise.all(landings);
    }
  } finally { // whatever happens, the code is readable
    slot.style.opacity = '';
    stage.remove();
  }
}
