// "Codes open in": counts down to `iso`, then calls `done` once. Hidden when there is no date.
let timer;
export function countdown(iso, done = () => {}) {
  clearInterval(timer);
  const box = document.getElementById('count');
  const end = iso ? Date.parse(iso) : 0;
  function draw() {
    const left = Math.ceil((end - Date.now()) / 1000);
    box.hidden = !(left > 0);
    if (!(left > 0)) { clearInterval(timer); if (iso) done(); return; }
    const parts = { d: Math.floor(left / 86400), h: Math.floor(left / 3600) % 24, m: Math.floor(left / 60) % 60, s: left % 60 };
    for (const [unit, n] of Object.entries(parts)) box.querySelector(`[data-unit=${unit}]`).textContent = String(n).padStart(2, '0');
  }
  if (iso) timer = setInterval(draw, 1000);
  draw();
}
