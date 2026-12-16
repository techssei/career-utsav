import { $, h, send, live, points, ordinal, boardRows } from './common.js';
import { snow, confetti, rollCode, countUp, replay, wait } from './fx.js';

const root = $('#pass');
const api = `/api/pass/${root.dataset.token}`;
let state = JSON.parse(root.dataset.state);
let opening = false; // a present is being opened
let newer = null; // news that arrived meanwhile

for (const el of document.querySelectorAll('.present')) snow(el);

/** Tap a present: it shakes while we save the choice, then the lid comes off. */
async function choose(id, box) {
  if (opening) return;
  if (id === state.selectedGameId) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  opening = true;
  $('#game-error').textContent = '';
  box.classList.add('shaking');
  const [r] = await Promise.all([send('POST', `${api}/game`, { gameId: id }), wait(550)]);
  box.classList.remove('shaking');
  if (!r.ok || !r.data.code) {
    opening = false;
    $('#game-error').textContent = r.data.error || 'That present didn\'t open. Tap it again.';
    $('#game-error').scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (newer) { state = newer; newer = null; render(); }
    return;
  }
  box.classList.add('open');
  confetti(box);
  await wait(550);
  const first = !state.code;
  state = newer && newer.rev > r.data.rev ? newer : r.data;
  newer = null;
  opening = false;
  render();
  window.scrollTo({ top: 0 });
  replay($('.tag'), 'swing');
  if (first) rollCode($('#code'), state.code);
  $('#who').focus({ preventScroll: true });
}

function present(g, i) {
  const picked = g.id === state.selectedGameId;
  return h('li', {}, h('button', {
    class: `box box--${i % 4}`, type: 'button', 'data-game': g.id, 'aria-pressed': String(picked),
    onclick: (e) => choose(g.id, e.currentTarget)
  }, h('i', { class: 'lid', 'aria-hidden': 'true' }), h('strong', {}, g.name), h('span', {}, g.description), picked && h('em', {}, 'Your game')));
}

function render() {
  const played = state.plays.length > 0;
  const chosen = state.games.find((g) => g.id === state.selectedGameId);
  const hasCode = !!state.code;

  // Before choosing, the presents fill the top of the page. After, they move below the code.
  $('#choose').hidden = hasCode;
  $('#ticket').hidden = !hasCode;
  $('#more').hidden = !hasCode || !state.games.length;
  const focused = document.activeElement?.dataset?.game; // rebuilding would drop keyboard focus
  $('#presents').replaceChildren(...(hasCode ? [] : state.games.map(present)));
  $('#more-presents').replaceChildren(...(hasCode ? state.games.map(present) : []));
  if (focused) document.querySelector(`[data-game="${focused}"]`)?.focus({ preventScroll: true });
  (hasCode ? $('#more-error') : $('#choose-error')).append($('#game-error'));

  if (hasCode) {
    $('#code').textContent = state.code;
    $('#hint').textContent = played ? 'Want another go? Show this code again.'
      : chosen ? `Show this code at the SSEI stall to play ${chosen.name}.` : 'Show this code at the SSEI stall to play.';
    $('#more-title').textContent = played ? 'Open another present' : 'Changed your mind?';
    $('#more-lead').textContent = played ? 'Pick another game and play again with the same code. Only your best score counts.'
      : 'Open a different present. Your code stays the same.';
  }

  $('#result').hidden = !played;
  if (played) {
    const last = state.plays[0];
    $('#points').textContent = `You scored ${points(last.points)}`;
    $('#rank').textContent = `${last.game}. You're ${ordinal(state.rank)} of ${state.total} on the leaderboard.`;
  }

  $('#courses').hidden = !state.courses;
  if (state.courses) {
    const notes = state.plays.filter((p, i, all) => p.afterText && all.findIndex((x) => x.game === p.game) === i);
    $('#after').replaceChildren(...notes.map((p) => h('p', { class: 'after' }, h('strong', {}, `${p.game}: `), p.afterText)));
    $('#courses-title').textContent = state.courses.title;
    $('#courses-lead').textContent = state.courses.lead;
    $('#course-list').replaceChildren(...state.courses.items.map((c) => h('li', {},
      h('a', { href: c.url, target: '_blank', rel: 'noopener' }, h('b', {}, c.name), h('span', {}, c.text)))));
  }

  $('#standings').hidden = !hasCode || !state.leaders.length;
  $('#board').replaceChildren(...boardRows(state.leaders));
}

render();
live(api, 5000, {
  rev: state.rev,
  onData(next) {
    if (next.rev < state.rev) return; // a slow reply from before the last change
    if (opening) { newer = next; return; } // don't spoil the surprise halfway
    const scored = next.plays.length > state.plays.length;
    state = next;
    render();
    if (scored) {
      window.scrollTo({ top: 0 });
      replay($('.tag'), 'swing');
      countUp($('#points'), state.plays[0].points, (n) => `You scored ${points(n)}`);
      confetti($('.tag'), 140);
    }
  },
  onStatus(r) {
    $('#offline').hidden = r.ok;
    if (!r.ok) $('#offline').textContent = r.status === 404 ? r.data.error : 'You\'re offline. Your code still works, and your score will appear when you reconnect.';
  }
});
