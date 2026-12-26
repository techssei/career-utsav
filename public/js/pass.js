import { $, send } from './common.js';
import { confetti, replay } from './fx.js';
import { countdown } from './countdown.js';

// One page, four steps: follow, then waitlist or code (whichever is on), then confirmed.
// The server decides the step; this only draws it and asks again now and then.
const root = $('#pass');
const api = `/api/pass/${root.dataset.token}`;
const boxes = [...document.querySelectorAll('.follow input')];
// Which Instagram pages they have opened. Some in-app browsers block storage, so memory counts too.
const opened = new Set();
const remember = (id) => { opened.add(id); try { localStorage.setItem(`umang-opened-${id}`, '1'); } catch { /* blocked */ } };
const hasOpened = (id) => { try { return opened.has(id) || localStorage.getItem(`umang-opened-${id}`) === '1'; } catch { return false; } };
const join = $('#join');
let state = JSON.parse(root.dataset.state);
let timer;
let counting;

// Close watch only while someone is at the stall with a code; the waitlist can wait a minute.
const EVERY = { waitlist: 60000, code: 8000 };

function render() {
  for (const el of document.querySelectorAll('[data-step]')) el.hidden = el.dataset.step !== state.step;
  $('#stage').dataset.now = state.step;
  renderFollow();
  if (state.opensAt !== counting) {
    counting = state.opensAt;
    // Spread out a little, so a full waitlist doesn't ask in the same second.
    countdown(counting, () => schedule(1000 + Math.random() * 6000));
  }
  const later = $('#prize-later'); // told early; after the band it is the end card instead
  if (later) later.hidden = !state.contest || !['waitlist', 'code'].includes(state.step);
  $('#contest').hidden = !state.contest;
  $('#band').hidden = state.step === 'follow';
  $('#band-text').textContent = state.code || '29 December';
  $('#band-text').classList.toggle('is-code', !!state.code);
}

function renderFollow(message) {
  const left = boxes.filter((b) => !b.checked).length;
  join.disabled = left > 0;
  join.textContent = state.open ? 'Show my code' : 'Join the waitlist';
  $('#join-hint').textContent = message || (left === 2 ? 'Follow both to continue.' : left === 1 ? 'One more to go.' : '');
}

function update(next) {
  const moved = next.step !== state.step;
  state = next;
  render();
  if (moved) {
    window.scrollTo({ top: 0 });
    document.querySelector(`[data-step='${state.step}'] h1`)?.focus({ preventScroll: true });
    replay($('#band'), 'arrive');
    if (state.step === 'confirmed') confetti($('#band'), 140);
  }
  schedule();
}

async function check() {
  clearTimeout(timer);
  if (document.hidden) return;
  const r = await send('GET', api);
  offline(r);
  if (r.ok) update(r.data);
  else if (r.status !== 404) schedule(8000); // 404: removed, so stop asking
}
function schedule(ms = EVERY[state.step]) {
  clearTimeout(timer);
  if (ms) timer = setTimeout(check, ms);
}
function offline(r) {
  $('#offline').hidden = r.ok;
  if (!r.ok) $('#offline').textContent = r.status === 0 ? 'You\'re offline. This page updates when you reconnect.' : r.data.error;
}

const save = (b) => fetch(`${api}/follow`, {
  method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account: b.value, done: b.checked })
}).catch(() => {}); // sent again by the button below
for (const b of boxes) {
  b.checked = state.followed.includes(b.value);
  document.querySelector(`[data-account='${b.value}']`).addEventListener('click', () => {
    // Opening the page ticks its box. keepalive: the phone may switch to Instagram straight away.
    remember(b.value);
    b.checked = true;
    renderFollow();
    save(b);
  });
  b.addEventListener('change', () => {
    if (b.checked && !hasOpened(b.value)) {
      b.checked = false;
      renderFollow(`Tap Follow ${b.dataset.handle} first.`);
      return;
    }
    renderFollow();
    save(b);
  });
}

join.addEventListener('click', async () => {
  join.disabled = true;
  // Sent again in case a tick didn't get through.
  for (const b of boxes) await send('POST', `${api}/follow`, { account: b.value, done: true });
  const r = await send('POST', `${api}/join`, {});
  offline(r);
  if (r.ok) update(r.data); else join.disabled = false;
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
window.addEventListener('online', check);
render();
schedule();
