import { $, send } from './common.js';

// One page, four steps: follow, then waitlist or code (whichever is on), then confirmed.
// The server decides the step; this only draws it and asks again now and then.
const $$ = (s) => [...document.querySelectorAll(s)];
const root = $('#pass');
const api = `/api/pass/${root.dataset.token}`;
const links = $$('.follow a');
const join = $('#join');
let state = JSON.parse(root.dataset.state);
const followed = new Set(state.followed);
let timer;

// Close watch only while someone is at the counter with a code; the waitlist can wait a minute.
const EVERY = { waitlist: 60000, code: 8000 };

function render() {
  for (const el of $$('#pass > section')) el.hidden = el.dataset.step !== state.step;
  $('#pass .crowd').dataset.lit = state.step === 'follow' ? 4 : 5;
  $('#code').textContent = state.code || '';
  $('#code').dataset.len = String(state.code || '').length;
  for (const el of $$('[data-contest]')) el.hidden = !state.contest;
  renderFollow();
}
function renderFollow() {
  for (const a of links) {
    const on = followed.has(a.dataset.account);
    a.classList.toggle('done', on);
    a.querySelector('em').textContent = on ? 'Done' : 'Follow';
  }
  const left = links.filter((a) => !followed.has(a.dataset.account)).length;
  join.disabled = left > 0;
  join.textContent = state.open ? 'Show my code' : 'Join the waitlist';
  $('#join-hint').textContent = left === 1 ? 'One more to go.' : '';
}
function update(next) {
  const moved = next.step !== state.step;
  state = next;
  render();
  if (moved) {
    window.scrollTo(0, 0);
    $(`#pass > section[data-step='${state.step}'] h1`).focus({ preventScroll: true });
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

for (const a of links) a.addEventListener('click', () => {
  followed.add(a.dataset.account);
  renderFollow();
  // keepalive: the phone may switch to Instagram straight away. Sent again by the button below.
  fetch(`${api}/follow`, {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account: a.dataset.account, done: true })
  }).catch(() => {});
});
join.addEventListener('click', async () => {
  join.disabled = true;
  for (const a of links) await send('POST', `${api}/follow`, { account: a.dataset.account, done: true });
  const r = await send('POST', `${api}/join`, {});
  offline(r);
  if (r.ok) update(r.data); else join.disabled = false;
});

$('#share').href = `https://wa.me/?text=${encodeURIComponent('Darshan ke liye khali haath jaoge kya? SSEI is giving out free glow bands on 29 December, 3 to 7 PM, at their Elgin Road office. Join the list here: https://career-utsav.ssei.co.in/?utm_source=whatsapp_share')}`;

document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
window.addEventListener('online', check);
render();
schedule();
