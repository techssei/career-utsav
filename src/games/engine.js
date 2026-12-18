'use strict';
/**
 * Match engine, from the stall-games app (career-utsav-games, 18 Dec 2026). Changed to keep no
 * state between requests: routes/play.js loads a match from the database, calls one method
 * here, and saves it again (see hydrate/dehydrate at the end). Players are identified by
 * our player id (as a string) where this file says "code".
 *
 * Match engine. The server owns the questions, the answers, the clock and the score,
 * so a phone can't send "I scored 100". Phones just poll a match "view" and post answers.
 *
 * Phases: lobby -> countdown -> ask <-> reveal -> (bonus -> bonus_reveal) -> done
 * A solo match is the same thing with one player.
 */
const U = require('./util');

const COUNTDOWN_MS = 3000;
const REVEAL_H2H_MS = 7000;
const REVEAL_SOLO_MS = 60000;
const BONUS_MS = 25000;
const BONUS_REVEAL_MS = 7000;
const LOBBY_MS = 15 * 60 * 1000;
const revealWait = (m) => m.game.revealMs || (m.players.length > 1 ? REVEAL_H2H_MS : REVEAL_SOLO_MS);

const SYMBOL = { INR: '₹', USD: '$', JPY: '¥', BRL: 'R$', CHF: 'CHF ', GBP: '£', EUR: '€', AUD: 'A$', CNY: 'CN¥', SAR: 'SAR ' };

function fmtNum(n) { return n.toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
function fmtLocal(cur, price) {
  const dec = price % 1 === 0 ? 0 : 2;
  return (SYMBOL[cur] || cur + ' ') + price.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: 2 });
}
function approxInr(v) {
  let r;
  if (v < 100) r = Math.round(v);
  else { const mag = Math.pow(10, Math.floor(Math.log10(v)) - 1); r = Math.round(v / mag) * mag; }
  return r;
}
const inrText = (v) => '₹' + fmtNum(approxInr(v));

/** Builds the question list for a game. Each q: {pub, score(choice), reveal(), max} */
function buildQuestions(game, data, rand, seen) {
  const pick = (pool, n) => {
    const fresh = pool.filter((q) => !seen.has(q.id));
    const rest = pool.filter((q) => seen.has(q.id));
    return U.shuffle(fresh, rand).concat(U.shuffle(rest, rand)).slice(0, n);
  };
  const id = game.id;

  if (id === 'brands') {
    return pick(data.logos, game.rounds).map((q) => {
      const others = U.shuffle(data.logos.filter((l) => l.id !== q.id), rand).slice(0, 3).map((l) => l.name);
      const opts = U.shuffle([q.name, ...others], rand);
      const best = opts.indexOf(q.name);
      return {
        qid: q.id, max: 10,
        // The drawing, not the id: the id is the brand's name (see logoArt in src/games/index.js).
        pub: { kind: 'logo', art: data.logoArt[q.id], options: opts.map((o, k) => ({ k, label: o })) },
        // faster = more points: the logo peels open as the clock runs
        score: (c, frac = 0) => (c === best ? (frac <= 0.35 ? 10 : frac <= 0.6 ? 8 : frac <= 0.85 ? 6 : 4) : 0),
        reveal: () => ({ best, answer: q.name, fact: q.fact }),
      };
    });
  }

  if (id === 'crisis') {
    return pick(data.crisis, game.rounds).map((q) => {
      const opts = U.shuffle(q.options, rand);
      return {
        qid: q.id, max: 20,
        pub: { kind: 'choice', emoji: q.emoji, title: q.title, text: q.text, fx: q.fx || null, options: opts.map((o, k) => ({ k, label: o.t, flag: o.ic })) },
        score: (c) => (opts[c] ? opts[c].pts : 0),
        reveal: () => ({ points: opts.map((o) => o.pts), best: opts.findIndex((o) => o.pts === 20), why: q.why }),
      };
    });
  }

  if (id === 'prices') {
    const fx = data.prices.fx;
    return pick(data.prices.items, game.rounds).map((q) => {
      const c = q.countries[Math.floor(rand() * q.countries.length)];
      const truth = c.price * fx[c.cur];
      const nice = (v) => { const mag = Math.pow(10, Math.floor(Math.log10(v)) - 1); return Math.max(1, Math.round(Math.round(v / mag) * mag)); };
      const min = nice(truth / (3 + rand() * 4)); const max = nice(truth * (2.5 + rand() * 4));
      return {
        qid: q.id, max: 20,
        pub: { kind: 'slider', emoji: q.emoji, title: q.product, country: c.name, flag: c.flag, min, max, options: [] },
        score: (g) => { const r = Math.max(g, truth) / Math.max(1, Math.min(g, truth)); return r <= 1.15 ? 20 : r <= 1.35 ? 15 : r <= 1.75 ? 10 : r <= 2.5 ? 5 : 0; },
        reveal: () => ({ truth: Math.round(truth), truthText: c.cur === 'INR' ? '₹' + fmtNum(c.price) : inrText(truth), local: c.cur === 'INR' ? '' : fmtLocal(c.cur, c.price), why: q.why }),
      };
    });
  }

  if (id === 'wild') {
    const yes = data.claims.filter((c) => c.true); const no = data.claims.filter((c) => !c.true);
    const half = Math.floor(game.rounds / 2);
    const chosen = U.shuffle([...pick(yes, half), ...pick(no, game.rounds - half)], rand);
    return chosen.map((q) => {
      const best = q.true ? 0 : 1;
      return {
        qid: q.id, max: 10,
        pub: { kind: 'swipe', emoji: q.emoji, text: q.text, options: [{ k: 0, label: 'TRUE' }, { k: 1, label: 'CAP' }] },
        score: (c) => (c === best ? 10 : 0),
        reveal: () => ({ best, why: q.why }),
      };
    });
  }

  if (id === 'emoji') {
    return pick(data.emoji, game.rounds).map((q) => {
      const opts = U.shuffle([q.answer, ...q.wrong], rand);
      const best = opts.indexOf(q.answer);
      return {
        qid: q.id, max: 10,
        pub: { kind: 'emoji', emojis: q.emojis, options: opts.map((o, k) => ({ k, label: o })) },
        score: (c) => (c === best ? 10 : 0),
        reveal: () => ({ best, answer: q.answer, fact: q.fact }),
      };
    });
  }

  if (id === 'rocket') {
    return pick(data.rocket, game.rounds).map((q) => {
      const best = q.answer === 'buy' ? 0 : 1;
      return {
        qid: q.id, max: 10,
        pub: {
          kind: 'binary', emoji: q.emoji, company: q.company, text: q.news,
          options: [{ k: 0, label: 'BUY', sub: 'Price will go UP' }, { k: 1, label: 'SELL', sub: 'Price will go DOWN' }],
        },
        score: (c) => (c === best ? 10 : 0),
        reveal: () => ({ best, why: q.why }),
      };
    });
  }
  throw new Error('No online engine for game ' + id);
}

class Engine {
  /** store: { seenSet(codes, gameId), markSeen(code, gameId, qids), addScore(row), playerByCode(code) } */
  constructor({ games, data, store }) {
    this.games = Object.fromEntries(games.map((g) => [g.id, g]));
    this.data = data;
    this.store = store;
  }

  newMatch(gameId, hostCode, mode, joinCode) {
    const game = this.games[gameId];
    const now = Date.now();
    const m = {
      id: U.randomId(), code: joinCode || null, gameId, game, mode, created: now, phase: 'lobby',
      seed: Math.floor(Math.random() * 2 ** 31), players: [{ code: hostCode, answers: [], score: 0, ms: 0, bonus: null }],
      qs: [], qIndex: -1, qStart: 0, deadline: 0, phaseAt: 0, revealAt: 0, ready: new Set(),
      limitMs: (game.perQuestionSeconds || 12) * 1000, recorded: false, result: null, tieNote: '',
    };
    if (mode !== 'h2h') this._start(m, now);
    return m;
  }

  join(m, playerCode) {
    m.players.push({ code: playerCode, answers: [], score: 0, ms: 0, bonus: null });
    m.code = null;
    this._start(m, Date.now());
  }

  toSolo(m) {
    if (m.phase !== 'lobby') return m;
    m.mode = 'solo';
    m.code = null;
    this._start(m, Date.now());
    return m;
  }

  /** The player leaves (or starts something else). */
  abandon(m, playerCode) {
    if (m.phase === 'done' || m.phase === 'abandoned') return;
    if (m.phase === 'lobby') m.phase = 'abandoned';
    else if (m.players.length === 1) {
      // A game counts once its first question has been shown (the answers are revealed as it
      // goes), so quitting or letting every question time out can't be used to learn them.
      if (m.qIndex >= 0) this._finish(m, Date.now()); else m.phase = 'abandoned';
    } else m.dropped = (m.dropped || []).concat(playerCode); // opponent keeps playing, leaver times out
  }

  _start(m, now) {
    const rand = U.mulberry32(m.seed);
    const seen = this.store.seenSet(m.players.map((p) => p.code), m.gameId);
    m.seenAtStart = [...seen];
    m.qs = buildQuestions(m.game, this.data, rand, seen);
    for (const p of m.players) this.store.markSeen(p.code, m.gameId, m.qs.map((q) => q.qid));
    m.phase = 'countdown';
    m.phaseAt = now + COUNTDOWN_MS;
  }


  // ---------- clock ----------
  tick(m, now = Date.now()) {
    for (let guard = 0; guard < 50; guard++) {
      if (m.phase === 'lobby') { if (now - m.created > LOBBY_MS) m.phase = 'abandoned'; return; }
      if (m.phase === 'countdown') {
        if (now < m.phaseAt) return;
        this._startQ(m, 0, now); continue;
      }
      if (m.phase === 'ask') {
        const allIn = m.players.every((p) => p.answers[m.qIndex]);
        if (!allIn && now < m.deadline) return;
        this._settleQ(m, now); continue;
      }
      if (m.phase === 'reveal') {
        const allReady = m.players.every((p) => m.ready.has(p.code) || (m.dropped || []).includes(p.code));
        const wait = revealWait(m);
        if (!allReady && now < m.revealAt + wait) return;
        if (m.qIndex + 1 < m.qs.length) { this._startQ(m, m.qIndex + 1, now); continue; }
        this._afterLastQuestion(m, now); continue;
      }
      if (m.phase === 'bonus') {
        const allIn = m.players.every((p) => p.bonus);
        if (!allIn && now < m.deadline) return;
        this._settleBonus(m, now); continue;
      }
      if (m.phase === 'bonus_reveal') {
        if (now < m.revealAt + BONUS_REVEAL_MS) return;
        this._finish(m, now); continue;
      }
      return;
    }
  }

  _startQ(m, i, now) {
    m.phase = 'ask'; m.qIndex = i; m.qStart = now; m.deadline = now + m.limitMs; m.ready = new Set();
  }
  _settleQ(m, now) {
    for (const p of m.players) {
      if (!p.answers[m.qIndex]) p.answers[m.qIndex] = { choice: null, pts: 0, ms: m.limitMs, at: now, timeout: true };
    }
    m.phase = 'reveal'; m.revealAt = now; m.ready = new Set();
  }
  _afterLastQuestion(m, now) {
    for (const p of m.players) { p.score = p.answers.reduce((a, r) => a + (r ? r.pts : 0), 0); p.ms = p.answers.reduce((a, r) => a + (r ? r.ms : 0), 0); }
    const tie = m.players.length === 2 && m.players[0].score === m.players[1].score;
    if (tie && m.gameId === 'prices' && this.data.prices.bonus) {
      m.phase = 'bonus'; m.deadline = now + BONUS_MS; return;
    }
    this._finish(m, now);
  }

  _bonusTruth() {
    const b = this.data.prices.bonus;
    const item = this.data.prices.items.find((i) => i.id === b.product);
    const c = item.countries.find((x) => x.name === b.country);
    return Math.round(c.price * this.data.prices.fx[c.cur]);
  }
  _settleBonus(m, now) {
    for (const p of m.players) if (!p.bonus) p.bonus = { guess: null, at: now, ms: BONUS_MS };
    m.phase = 'bonus_reveal'; m.revealAt = now;
  }

  _finish(m, now) {
    for (const p of m.players) { p.score = p.answers.reduce((a, r) => a + (r ? r.pts : 0), 0); p.ms = p.answers.reduce((a, r) => a + (r ? r.ms : 0), 0); }
    let winner = null; // index or 'tie'
    if (m.players.length === 2) {
      const [a, b] = m.players;
      if (a.score !== b.score) winner = a.score > b.score ? 0 : 1;
      else if (m.gameId === 'prices' && a.bonus && b.bonus) {
        const truth = this._bonusTruth();
        const da = a.bonus.guess === null ? Infinity : Math.abs(a.bonus.guess - truth);
        const db = b.bonus.guess === null ? Infinity : Math.abs(b.bonus.guess - truth);
        if (da !== db) { winner = da < db ? 0 : 1; m.tieNote = 'Tied on points, so the closest price guess won.'; }
        else if (a.bonus.ms !== b.bonus.ms) { winner = a.bonus.ms < b.bonus.ms ? 0 : 1; m.tieNote = 'Tied on points and guesses, so the faster player won.'; }
      } else if (a.ms !== b.ms) { winner = a.ms < b.ms ? 0 : 1; m.tieNote = 'Tied on points, so the faster player won.'; }
      if (winner === null) winner = 'tie';
    }
    m.winner = winner;
    m.phase = 'done';
    m.finishedAt = now;
    if (!m.recorded) {
      m.recorded = true;
      m.players.forEach((p, i) => {
        if (m.qIndex < 0) return; // no question was ever shown: nothing to record
        const opp = m.players[1 - i];
        const result = m.players.length === 1 ? 'solo' : winner === 'tie' ? 'tie' : winner === i ? 'won' : 'lost';
        const row = this.store.addScore({
          code: p.code, game: m.gameId, mode: 'online', score: p.score, opponent: opp ? opp.code : '', result, ms: p.ms,
          detail: { matchId: m.id },
        });
        p.scoreRowId = row.id;
      });

    }
  }

  // ---------- actions ----------
  answer(m, playerCode, qIndex, choice, now = Date.now()) {
    this.tick(m, now);
    const p = m.players.find((x) => x.code === playerCode);
    if (!p) throw httpErr(403, 'Not in this match');
    if (m.phase === 'bonus') {
      if (p.bonus) return;
      const g = Number(choice);
      if (!Number.isFinite(g) || g < 0 || g > 1e6) throw httpErr(400, 'Enter a number');
      p.bonus = { guess: Math.round(g), at: now, ms: now - (m.deadline - BONUS_MS) };
      this.tick(m, now);
      return;
    }
    if (m.phase !== 'ask' || qIndex !== m.qIndex) return; // too late or stale: ignore quietly
    if (p.answers[m.qIndex]) return;
    const q = m.qs[m.qIndex];
    const c = Number(choice);
    if (q.pub.kind === 'slider') { if (!Number.isFinite(c) || c <= 0 || c > 1e9) throw httpErr(400, 'Bad guess'); }
    else if (!Number.isInteger(c) || c < 0 || c >= q.pub.options.length) throw httpErr(400, 'Bad choice');
    const spent = Math.min(m.limitMs, now - m.qStart);
    p.answers[m.qIndex] = { choice: c, pts: q.score(c, spent / m.limitMs), ms: spent, at: now };
    this.tick(m, now);
  }
  ready(m, playerCode, now = Date.now()) {
    this.tick(m, now);
    if (m.phase === 'reveal') m.ready.add(playerCode);
    this.tick(m, now);
  }

  // ---------- view for a phone ----------
  view(m, playerCode, now = Date.now()) {
    this.tick(m, now);
    const meIdx = m.players.findIndex((p) => p.code === playerCode);
    if (meIdx < 0) throw httpErr(403, 'Not in this match');
    const me = m.players[meIdx];
    const opp = m.players[1 - meIdx] || null;
    const oppP = opp ? this.store.playerByCode(opp.code) : null;
    const v = {
      id: m.id, game: m.gameId, mode: m.mode, phase: m.phase, serverNow: now, matchCode: m.code,
      rounds: m.qs.length || m.game.rounds, qIndex: m.qIndex, limitMs: m.limitMs,
      opp: opp ? { name: U.displayName(oppP), code: opp.code } : null,
    };
    if (m.phase === 'countdown') v.startsAt = m.phaseAt;
    const running = m.phase === 'ask' || m.phase === 'reveal';
    if (running) {
      const q = m.qs[m.qIndex];
      v.q = q.pub;
      v.max = q.max;
      v.deadline = m.deadline; v.qStart = m.qStart;
      const myA = me.answers[m.qIndex];
      v.you = { answered: !!myA, choice: myA ? myA.choice : null, score: this._scoreSoFar(me, m, m.phase === 'reveal') };
      if (opp) v.opp.answered = !!opp.answers[m.qIndex];
      if (opp) v.opp.score = this._scoreSoFar(opp, m, m.phase === 'reveal');
      if (m.phase === 'reveal') {
        v.reveal = q.reveal();
        v.reveal.mine = { choice: myA.choice, pts: myA.pts, timeout: !!myA.timeout };
        if (opp) { const oA = opp.answers[m.qIndex]; v.reveal.theirs = { choice: oA.choice, pts: oA.pts, timeout: !!oA.timeout }; }
        v.reveal.last = m.qIndex + 1 >= m.qs.length;
        v.reveal.iAmReady = m.ready.has(playerCode);
        v.reveal.revealMs = m.players.length > 1 || m.game.revealMs ? revealWait(m) : null;
        v.reveal.revealAt = m.revealAt;
        v.reveal.oppReady = opp ? m.ready.has(opp.code) : false;
      }
    }
    if (m.phase === 'bonus' || m.phase === 'bonus_reveal') {
      const b = this.data.prices.bonus;
      v.bonus = { text: b.text, emoji: b.emoji, deadline: m.deadline, youIn: !!me.bonus, oppIn: !!(opp && opp.bonus) };
      v.you = { score: me.score }; v.opp = Object.assign(v.opp || {}, { score: opp ? opp.score : 0 });
      if (m.phase === 'bonus_reveal') v.bonus.reveal = { truth: this._bonusTruth(), you: me.bonus.guess, opp: opp ? opp.bonus.guess : null };
    }
    if (m.phase === 'done') {
      v.final = {
        you: { score: me.score, ms: me.ms, breakdown: me.answers.map((a, i) => ({ pts: a ? a.pts : 0, max: m.qs[i].max })) },
        opp: opp ? { score: opp.score, name: U.displayName(oppP) } : null,
        result: m.players.length === 1 ? 'solo' : m.winner === 'tie' ? 'tie' : m.winner === meIdx ? 'won' : 'lost',
        tieNote: m.tieNote, recorded: !!me.scoreRowId,
      };
    }
    return v;
  }
  _scoreSoFar(p, m, includeCurrent) {
    let s = 0;
    for (let i = 0; i < p.answers.length; i++) {
      if (i === m.qIndex && !includeCurrent) continue;
      if (p.answers[i]) s += p.answers[i].pts;
    }
    return s;
  }
}

function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }

/** Host-side script: a fresh set of questions WITH answers, to read out at the table. */
function hostScript(gameId, games, data) {
  const game = games.find((g) => g.id === gameId);
  if (gameId === 'brands') return { game, items: U.shuffle(data.brands.filter((b) => !b.spare)).slice(0, 10), spares: data.brands.filter((b) => b.spare) };
  const rand = Math.random;
  const qs = buildQuestions(game, data, rand, new Set());
  return {
    game,
    items: qs.map((q, i) => {
      const r = q.reveal();
      const out = { n: i + 1, kind: q.pub.kind, emoji: q.pub.emoji, title: q.pub.title || q.pub.company || '', text: q.pub.text || q.pub.emojis || '', options: q.pub.options.map((o) => o.label), best: r.best, why: r.why || null, points: r.points || null, rows: r.rows || null };
      if (q.pub.kind === 'emoji') { out.text = q.pub.emojis; out.answer = r.answer; out.fact = r.fact; }
      return out;
    }),
  };
}

/** A match as stored: no game object, no question functions, the ready set as a list. */
function dehydrate(m) {
  const { game, qs, ready, ...rest } = m;
  return { ...rest, ready: [...ready] };
}
/** Back to a live match: the questions are rebuilt from the seed and the questions already seen. */
function hydrate(state, games, data) {
  const m = { ...state, game: games.find((g) => g.id === state.gameId), ready: new Set(state.ready || []), qs: [] };
  if (state.seenAtStart) m.qs = buildQuestions(m.game, data, U.mulberry32(m.seed), new Set(state.seenAtStart));
  return m;
}

module.exports = { Engine, hostScript, httpErr, buildQuestions, hydrate, dehydrate, LOBBY_MS };
