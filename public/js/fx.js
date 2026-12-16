// Decoration only: every page works the same without it. People who ask their device for less
// motion get the end result straight away.
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (ms) => new Promise((r) => setTimeout(r, calm ? 0 : ms));

const COLOURS = ['#f0cb66', '#ffffff', '#2f9b72', '#ff9d8a', '#bfd8ef'];

function fit(canvas, w, h) {
  const d = Math.min(devicePixelRatio || 1, 2);
  canvas.width = w * d;
  canvas.height = h * d;
  const c = canvas.getContext('2d');
  c.scale(d, d);
  return c;
}

/** Slow snow inside `host`, behind its content. */
export function snow(host) {
  if (calm || !host) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'snow';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  let c;
  let w = 0;
  let h = 0;
  let flakes = [];
  new ResizeObserver(() => {
    w = host.clientWidth;
    h = host.clientHeight;
    c = fit(canvas, w, h);
    const n = Math.min(70, Math.round((w * h) / 9000));
    flakes = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 2.4, v: 14 + Math.random() * 26, p: Math.random() * 6.3
    }));
  }).observe(host);
  let last = performance.now();
  requestAnimationFrame(function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (c) {
      c.clearRect(0, 0, w, h);
      c.fillStyle = 'rgba(255,255,255,.6)';
      for (const f of flakes) {
        f.y += f.v * dt;
        f.x += Math.sin(t / 1400 + f.p) * 9 * dt;
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        c.beginPath();
        c.arc(f.x, f.y, f.r, 0, 6.3);
        c.fill();
      }
    }
    requestAnimationFrame(frame);
  });
}

/** A burst of paper from the middle of `el`. */
export function confetti(el, count = 90) {
  if (calm || !el) return;
  const box = el.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const c = fit(canvas, innerWidth, innerHeight);
  const bits = Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.5;
    const s = 260 + Math.random() * 520;
    return {
      x: box.left + box.width / 2, y: box.top + Math.min(box.height / 2, 120), vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      w: 6 + Math.random() * 6, h: 4 + Math.random() * 8, r: Math.random() * 6, vr: (Math.random() - 0.5) * 14, colour: COLOURS[i % COLOURS.length]
    };
  });
  const start = performance.now();
  let last = start;
  requestAnimationFrame(function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    const age = (t - start) / 1000;
    if (age > 2.6) { canvas.remove(); return; }
    c.clearRect(0, 0, innerWidth, innerHeight);
    c.globalAlpha = Math.min(1, (2.6 - age) * 1.6);
    for (const b of bits) {
      b.vy += 900 * dt;
      b.vx *= 1 - 1.4 * dt;
      b.vy *= 1 - 1.1 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.r += b.vr * dt;
      c.save();
      c.translate(b.x, b.y);
      c.rotate(b.r);
      c.scale(1, Math.cos(b.r * 1.7)); // flutters as it falls
      c.fillStyle = b.colour;
      c.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      c.restore();
    }
    requestAnimationFrame(frame);
  });
}

/** Digits spin and stop one by one, left to right. Always ends on the real code. */
export function rollCode(el, code) {
  if (calm) { el.textContent = code; return; }
  const start = performance.now();
  requestAnimationFrame(function frame(t) {
    const age = t - start;
    const stopped = Math.floor((age - 250) / 200);
    el.textContent = [...code].map((d, i) => (i < stopped ? d : Math.floor(Math.random() * 10))).join('');
    if (stopped < code.length) setTimeout(() => requestAnimationFrame(frame), 45);
    else el.textContent = code;
  });
}

/** Counts up to `to`, writing each step with `format`. */
export function countUp(el, to, format) {
  if (calm) { el.textContent = format(to); return; }
  el.textContent = format(0);
  const start = performance.now();
  requestAnimationFrame(function frame(t) {
    const k = Math.min(1, (t - start) / 1300);
    el.textContent = format(k < 1 ? Math.round(to * (1 - (1 - k) ** 3)) : to);
    if (k < 1) requestAnimationFrame(frame);
  });
}

/** Restarts a CSS animation class. */
export function replay(el, name) {
  el.classList.remove(name);
  void el.getBoundingClientRect();
  el.classList.add(name);
}
