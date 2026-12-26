// Decoration only: every page works the same without it. People who ask their device for less
// motion get the end result straight away.
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const COLOURS = ['#f6bd2c', '#ffffff', '#2456e6', '#e0344f', '#8fb0ff'];

function fit(canvas, w, h) {
  const d = Math.min(devicePixelRatio || 1, 2);
  canvas.width = w * d;
  canvas.height = h * d;
  const c = canvas.getContext('2d');
  c.scale(d, d);
  return c;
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

/** Restarts a CSS animation class. */
export function replay(el, name) {
  el.classList.remove(name);
  void el.getBoundingClientRect();
  el.classList.add(name);
}
