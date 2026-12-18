import { $, h, live, points, ordinal, boardRows } from './common.js';
import { snow, confetti, countUp, replay, wait } from './fx.js';
import { ride } from './ride.js';

// The first time, a present waits here: opening it sends Santa off with the player code.
// After that the page goes straight to the code, the score and the leaderboard.
const root = $('#pass');
const api = `/api/pass/${root.dataset.token}`;
const seenKey = `utsav-code-${root.dataset.token}`;
let state = JSON.parse(root.dataset.state);
let opened = localStorage.getItem(seenKey) === '1' || state.plays.length > 0;
let opening = false;

snow($('#choose'));

$('#gift').addEventListener('click', async (e) => {
  if (opening) return;
  opening = true;
  const box = e.currentTarget;
  box.classList.add('shaking');
  await wait(600);
  box.classList.remove('shaking');
  box.classList.add('open');
  confetti(box, 50);
  await wait(200);
  await ride(box, state.code, () => {
    opened = true;
    localStorage.setItem(seenKey, '1');
    render();
    window.scrollTo({ top: 0 });
  });
  opening = false;
  replay($('.tag'), 'swing');
  confetti($('.tag'), 70);
  $('#who').focus({ preventScroll: true });
});

function render() {
  $('#choose').hidden = opened;
  $('#ticket').hidden = !opened;
  $('#code').textContent = state.code;
  const played = state.plays.length;
  $('#result').hidden = !played;
  if (played) {
    $('#points').textContent = `Your score: ${points(state.average)}`;
    $('#rank').textContent = `${played} ${played === 1 ? 'game' : 'games'} played. You're ${ordinal(state.rank)} of ${state.total} on the leaderboard.`;
  }
  $('#courses').hidden = !state.courses;
  if (state.courses) {
    $('#courses-title').textContent = state.courses.title;
    $('#courses-lead').textContent = state.courses.lead;
    $('#course-list').replaceChildren(...state.courses.items.map((c) => h('li', {},
      h('a', { href: c.url, target: '_blank', rel: 'noopener' }, h('b', {}, c.name), h('span', {}, c.text)))));
  }
  $('#standings').hidden = !opened || !state.leaders.length;
  $('#board').replaceChildren(...boardRows(state.leaders));
}

render();
live(api, 5000, {
  rev: state.rev,
  onData(next) {
    if (next.rev < state.rev) return; // a slow reply from before the last change
    const scored = next.plays.length > state.plays.length;
    state = next;
    if (opening) return; // the ride shows the code; the rest can wait
    render();
    if (scored && opened) {
      replay($('.tag'), 'swing');
      countUp($('#points'), state.average, (n) => `Your score: ${points(n)}`);
      confetti($('.tag'), 140);
    }
  },
  onStatus(r) {
    $('#offline').hidden = r.ok;
    if (!r.ok) $('#offline').textContent = r.status === 404 ? r.data.error : 'You\'re offline. Your code still works, and your score will appear when you reconnect.';
  }
});
