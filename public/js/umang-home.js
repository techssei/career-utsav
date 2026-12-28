import { $, send } from './common.js';

// First screen and sign-up form. After signing up, the server's own page for that person takes over.
const $$ = (s) => [...document.querySelectorAll(s)];
const form = $('#signup');
const next = $('#next');
const F = form.elements;
const NAMES = ['first', 'last', 'phone', 'otp', 'email', 'plan'].filter((n) => F[n]); // plan and OTP can be off
const sendBtn = $('#otp-send'); // only there when the OTP step is on
// Where they came from, e.g. /?utm_source=instagram&utm_medium=story&utm_campaign=umang. Read once, when the
// page opens: the form is on this same page, so it goes with the sign-up. The server cleans and shortens it.
const UTM = {};
for (const [k, val] of new URLSearchParams(location.search)) {
  if (['utm_source', 'utm_medium', 'utm_campaign'].includes(k.toLowerCase()) && !UTM[k.toLowerCase()] && val.trim()) UTM[k.toLowerCase()] = val.slice(0, 300);
}

function show(view) {
  document.body.dataset.view = view;
  for (const v of $$('.view')) v.hidden = v.id !== view;
  window.scrollTo(0, 0);
}

/* ---------- checks ---------- */
const digits = (v) => { const d = v.replace(/\D/g, ''); return d.length > 10 ? d.replace(/^(0091|91|0)/, '') : d; };
const value = (n) => (F[n] ? (F[n].value || '').trim() : '');
const goodPhone = () => /^[6-9]\d{9}$/.test(digits(value('phone')));
const goodEmail = () => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value('email'));
const otp = { asked: '', done: '', token: '', busy: false };
const checks = {
  first: () => (value('first') ? '' : 'Add your first name.'),
  last: () => (value('last') ? '' : 'Add your last name.'),
  phone: () => (!goodPhone() ? 'Enter a 10-digit Indian mobile number.' : !sendBtn || otp.done || otp.asked ? '' : 'Tap Get OTP to confirm this number.'),
  otp: () => (otp.done || !otp.asked ? '' : 'Enter the 6-digit OTP we sent you.'),
  email: () => (goodEmail() ? '' : 'Enter a full email, like name@gmail.com.'),
  plan: () => (value('plan') ? '' : 'Pick the one that fits best.')
};

function error(n, msg) {
  const slot = document.getElementById(`${n}-error`) || $('#form-error');
  slot.textContent = msg || '';
  const el = F[n];
  if (el && el.setAttribute) el.setAttribute('aria-invalid', msg ? 'true' : 'false');
}

// One light on the band for each part that is done.
function light() {
  const done = [value('first') && value('last'), sendBtn ? otp.done : goodPhone(), goodEmail(), value('plan')].map(Boolean);
  $$('#charge i').forEach((el, i) => el.classList.toggle('on', done[i]));
  $('#form .crowd').dataset.lit = done.filter(Boolean).length;
}

/* ---------- opening and leaving the form ---------- */
for (const b of $$('[data-open]')) b.addEventListener('click', () => {
  show('form'); light();
  $('#form-title').focus({ preventScroll: true });
  history.pushState({ form: true }, '');
});
$('#back').addEventListener('click', () => history.back());
// The phone's own Back button returns to the first screen instead of leaving the page.
window.addEventListener('popstate', (e) => show(e.state && e.state.form ? 'form' : 'home'));

/* ---------- OTP ---------- */
if (sendBtn) {
  const box = $('#otp-box');
  const again = $('#otp-again');
  let tick;

  const label = () => {
    sendBtn.textContent = otp.done ? 'Verified' : otp.asked ? 'Sent' : 'Get OTP';
    sendBtn.disabled = !!(otp.done || otp.asked);
    sendBtn.classList.toggle('ok', !!otp.done);
  };
  const cells = () => {
    const v = F.otp.value;
    $$('.cells i').forEach((c, i) => { c.textContent = v[i] || ''; c.classList.toggle('at', i === Math.min(v.length, 5)); });
  };
  const countdown = (s) => {
    clearInterval(tick);
    const draw = () => { again.disabled = s > 0; again.textContent = s > 0 ? `Send it again in ${s}s` : 'Send it again'; if (s-- <= 0) clearInterval(tick); };
    draw(); tick = setInterval(draw, 1000);
  };
  otp.changed = () => { // forget the old check when the number changes
    if (otp.asked !== digits(value('phone')) && (otp.asked || otp.done)) otp.reset();
  };
  otp.reset = () => {
    Object.assign(otp, { asked: '', done: '', token: '' });
    clearInterval(tick); box.hidden = true; F.otp.value = ''; cells(); error('otp', '');
    label();
  };
  otp.send = async () => {
    if (otp.busy) return;
    if (!goodPhone()) { error('phone', 'Enter a 10-digit Indian mobile number.'); F.phone.focus(); return; }
    const phone = digits(value('phone'));
    otp.busy = true; sendBtn.disabled = again.disabled = true; if (!otp.asked) sendBtn.textContent = 'Sending';
    error('phone', ''); error('otp', '');
    const r = await send('POST', '/api/otp/send', { phone });
    otp.busy = false;
    if (digits(value('phone')) !== phone) { label(); return; }
    // Switched off on the server, or not set up there: the form still works without it.
    if (r.status === 404 || (r.ok && r.data.skip)) { otp.asked = otp.done = phone; box.hidden = true; label(); sendBtn.textContent = 'Saved'; light(); return; }
    if (!r.ok) { error(otp.asked ? 'otp' : 'phone', (r.data.errors && r.data.errors.phone) || r.data.error); label(); if (otp.asked) again.disabled = false; return; }
    otp.asked = phone; label();
    $('#otp-label').textContent = `Enter the OTP we sent ${r.data.channel === 'whatsapp' ? 'on WhatsApp' : 'by SMS'} to ${phone.slice(0, 5)} ${phone.slice(5)}`;
    box.hidden = false; F.otp.value = ''; cells(); F.otp.focus();
    countdown(30);
  };
  otp.verify = async () => {
    if (otp.busy || otp.done || F.otp.value.length !== 6) return;
    const phone = otp.asked;
    otp.busy = true;
    const r = await send('POST', '/api/otp/verify', { phone, otp: F.otp.value });
    otp.busy = false;
    if (otp.asked !== phone) return; // they changed the number meanwhile
    if (!r.ok) { error('otp', r.data.error); if (r.status) { F.otp.value = ''; cells(); } F.otp.focus(); return; }
    otp.done = phone; otp.token = r.data.token || '';
    clearInterval(tick); box.hidden = true; error('phone', ''); label(); light();
    if (!value('email')) F.email.focus();
  };
  otp.typed = () => { F.otp.value = F.otp.value.replace(/\D/g, '').slice(0, 6); cells(); otp.verify(); };
  sendBtn.addEventListener('click', otp.send);
  again.addEventListener('click', otp.send);
}

/* ---------- typing ---------- */
// Common typos from our last event: gmail.con, gmial.com and friends.
const TYPOS = [[/@g(mial|amil|mai|mal|nail|mail)\.(com|con|co|cm|comm|in)$/i, '@gmail.com'], [/@gmail$/i, '@gmail.com'], [/@(yaho|yahooo|yhoo)\.com$/i, '@yahoo.com'], [/\.con$/i, '.com']];
const fix = $('#email-fix');
function suggest() {
  const v = value('email');
  const typo = TYPOS.find(([re]) => re.test(v));
  const s = typo ? v.replace(typo[0], typo[1]) : v;
  fix.hidden = s === v;
  fix.textContent = `Did you mean ${s}?`;
  fix.dataset.to = s;
  return !fix.hidden;
}
let asked = ''; // sending stops once for a suggestion, then their spelling is accepted
fix.addEventListener('click', () => { F.email.value = fix.dataset.to; fix.hidden = true; error('email', ''); light(); });
F.email.addEventListener('change', () => { if (asked !== value('email')) suggest(); });

form.addEventListener('input', (e) => {
  const n = e.target.name;
  if (!n) return;
  error(n, ''); error('form', '');
  if (n === 'phone') {
    // Phones often autofill +91 or a leading 0; the +91 is already printed beside the box.
    const raw = e.target.value;
    if ((/^\s*(\+|00)/.test(raw) || raw.replace(/\D/g, '').length > 10) && digits(raw).length === 10) e.target.value = digits(raw);
    if (sendBtn) otp.changed();
  }
  if (n === 'otp') otp.typed();
  if (n === 'email') fix.hidden = true;
  light();
});
// "Next" on the phone keyboard moves down the form instead of sending it half done.
form.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  const go = {
    first: () => F.last.focus(),
    last: () => F.phone.focus(),
    phone: () => (!sendBtn || otp.done ? F.email.focus() : otp.send()),
    otp: () => otp.verify(),
    email: () => F.email.blur()
  }[e.target.name];
  if (go) { e.preventDefault(); go(); }
});

/* ---------- sending ---------- */
function point(n) {
  const el = n === 'plan' ? F.plan[0] : F[n];
  el.focus({ preventScroll: true });
  el.closest('.f').scrollIntoView({ block: 'center' });
}
let busy = false;
function working(on) { busy = on; next.disabled = on; next.textContent = on ? 'One second' : 'Get my free band'; }

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy || otp.busy) return;
  let bad = '';
  for (const n of NAMES) { const m = checks[n](); error(n, m); if (m && !bad) bad = n; }
  if (bad) { point(bad); return; }
  if (asked !== value('email') && suggest()) { asked = value('email'); point('email'); return; }
  working(true);
  const body = { name: `${value('first')} ${value('last')}`, phone: digits(value('phone')), email: value('email') };
  if (F.plan) body.plan = value('plan');
  if (otp.token) body.otpToken = otp.token;
  Object.assign(body, UTM);
  const r = await send('POST', '/api/register', body);
  if (r.ok) {
    if (window.utsavTrack) await window.utsavTrack.lead(); // GTM and Meta: a lead, nothing personal
    location.href = r.data.url; return;
  }
  working(false);
  if (r.data.needOtp && sendBtn) otp.reset(); // the check ran out: ask again
  const { name, ...errs } = r.data.errors || { form: r.data.error };
  if (name) errs.first = name;
  for (const [k, m] of Object.entries(errs)) error(k, m);
  const first = NAMES.find((k) => errs[k]);
  if (first) point(first);
});
// Coming back with the browser's Back button restores the page as it was left.
window.addEventListener('pageshow', () => working(false));

/* ---------- bands switch on when the footer crowd comes into view ---------- */
const foot = $('.foot .crowd');
if ('IntersectionObserver' in window) {
  new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { foot.dataset.lit = 5; o.disconnect(); } }, { threshold: 0.45 }).observe(foot);
} else foot.dataset.lit = 5;
