import { $, live, boardRows } from './common.js';
import { snow, confetti, calm } from './fx.js';

const board = $('#board');
const rows = () => [...board.children];
snow($('.screen'));
let before = new Map(); // player -> points, from the last update

live('/api/leaderboard', 4000, {
  onData({ leaders }, first) {
    const places = new Map(rows().map((el) => [el.dataset.key, el.offsetTop]));
    const leader = rows()[0]?.dataset.key;
    $('#empty').hidden = leaders.length > 0;
    board.replaceChildren(...boardRows(leaders));
    const now = new Map(leaders.map((l) => [String(l.id), l.points]));
    if (!first && !calm) {
      for (const el of rows()) {
        const key = el.dataset.key;
        if (places.get(key) > el.offsetTop) el.classList.add('rising'); // passes over the others
        // Slide from the old place to the new one; newcomers come in from the side.
        const from = places.has(key) ? `translateY(${places.get(key) - el.offsetTop}px)` : 'translateX(-60px)';
        el.animate([{ transform: from, opacity: places.has(key) ? 1 : 0 }, { transform: 'none', opacity: 1 }], { duration: 900, easing: 'cubic-bezier(.2,.9,.25,1)' });
        if (before.get(key) !== now.get(key)) el.animate([{ backgroundColor: '#f8dd8c' }, { backgroundColor: '#f8dd8c', offset: 0.6 }, { backgroundColor: '#fff' }], { duration: 5000 });
      }
      if (rows()[0] && rows()[0].dataset.key !== leader) confetti(rows()[0], 160);
    }
    before = now;
  }
});
