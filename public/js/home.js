import { $, send } from './common.js';
import { snow, replay } from './fx.js';

const form = $('#tag-form');
const button = form.querySelector('button[type=submit]');
const santa = $('#santa');

snow($('.present'));

// ---- Secret Santa ---------------------------------------------------------------------
const pupils = santa.querySelectorAll('.pupil');
function lookAt(x, y) {
  const b = santa.getBoundingClientRect();
  const dx = x - (b.left + b.width / 2);
  const dy = y - (b.top + b.height * 0.6);
  const d = Math.hypot(dx, dy) || 1;
  const reach = Math.min(1, d / 120) * 4.5;
  for (const p of pupils) p.style.transform = `translate(${(dx / d) * reach}px, ${(dy / d) * reach}px)`;
}
/** Follows the end of what is being typed. */
function watch(input) {
  const b = input.getBoundingClientRect();
  lookAt(b.left + Math.min(b.width, 14 + String(input.value || '').length * 9), b.top + b.height / 2);
}
window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') lookAt(e.clientX, e.clientY); });
form.addEventListener('focusin', (e) => { if (e.target.name) watch(e.target); });

const lines = ['Shh. You didn\'t see me.', 'Still not here.', 'Go on, fill in the tag.'];
let taps = 0;
let hush;
santa.addEventListener('click', () => {
  $('#santa-says').textContent = lines[taps++ % lines.length];
  $('#santa-says').hidden = false;
  replay(santa, 'duck');
  clearTimeout(hush);
  hush = setTimeout(() => { $('#santa-says').hidden = true; }, 2600);
});

// ---- form -----------------------------------------------------------------------------
function showError(field, message) {
  const slot = document.getElementById(`${field}-error`) || $('#form-error');
  slot.textContent = message || '';
  const input = form.elements[field];
  if (input && input.setAttribute) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}

form.addEventListener('input', (e) => {
  if (!e.target.name) return;
  showError(e.target.name, '');
  watch(e.target);
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  for (const f of ['name', 'phone', 'email', 'role', 'form']) showError(f, '');
  button.disabled = true;
  const r = await send('POST', '/api/register', Object.fromEntries(new FormData(form)));
  if (r.ok) { location.href = r.data.url; return; }
  button.disabled = false;
  replay(santa, 'no');
  const errors = r.data.errors || { form: r.data.error || 'That did not go through. Try again.' };
  for (const [field, message] of Object.entries(errors)) showError(field, message);
  const first = ['name', 'phone', 'email', 'role'].find((f) => errors[f]);
  if (first) (form.elements[first].focus ? form.elements[first] : form.elements[first][0]).focus();
});

// Coming back with the browser's Back button restores the page as it was left.
window.addEventListener('pageshow', () => { button.disabled = false; });
