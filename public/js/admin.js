import { $, h, send, live } from './common.js';

const SHOWN = 100; // rows drawn at once; search reaches the rest
const PLANS = Object.fromEntries(JSON.parse($('main').dataset.plans).map((p) => [p.id, p.label]));
const people = new Map();
let settings = null;
let filter = 'all';
let openId = null;
let justConfirmed = null; // still open after its band was given: green, not a "used" warning
let settingsTouched = false; // don't overwrite a change being made
const arrived = new Map(); // id -> when they appeared, for the highlight

const when = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const status = (p) => (p.confirmedAt ? 'confirmed' : p.joinedAt ? 'joined' : 'unfinished');
const LABEL = { confirmed: 'Band given', joined: 'Joined', unfinished: 'Not finished' };

function note(message, bad = false, el = $('#note')) {
  el.textContent = message;
  el.classList.toggle('bad', bad);
}

/** A button that asks once more before acting. */
function confirmButton(label, sure, action) {
  let armed = false;
  return h('button', {
    class: 'danger', type: 'button',
    onclick: async (e) => {
      const b = e.currentTarget;
      if (!armed) {
        armed = true;
        b.textContent = sure;
        setTimeout(() => { armed = false; b.textContent = label; }, 4000);
        return;
      }
      b.disabled = true;
      const r = await action();
      b.disabled = false;
      if (r.ok) { note(''); check(); } else note(r.data.error, true);
    }
  }, label);
}

// ---- list -------------------------------------------------------------------------------
function matches(p, q) {
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  return p.name.toLowerCase().includes(q) || p.email.includes(q) || (digits && (p.code.startsWith(digits) || p.phone.includes(digits)));
}

function renderList() {
  const q = $('#find').value.trim().toLowerCase();
  const all = [...people.values()].sort((a, b) => b.id - a.id);
  // A search looks through everyone, whichever filter is on.
  const list = all.filter((p) => (q ? matches(p, q) : filter === 'all' || status(p) === filter));
  const n = (s) => all.filter((p) => status(p) === s).length;
  $('#count').textContent = `${all.length} signed up, ${n('joined') + n('confirmed')} joined, bands given: ${n('confirmed')}`;
  $('#rows').replaceChildren(...list.slice(0, SHOWN).map((p) => h('tr', {
    class: [p.id === openId && 'open', Date.now() - (arrived.get(p.id) || 0) < 4000 && 'fresh'].filter(Boolean).join(' '), onclick: () => open(p.id)
  },
  h('td', {}, h('button', { class: 'open-player', type: 'button', 'aria-label': `Open ${p.name}, code ${p.code}` }, p.code)),
  h('td', {}, h('span', { class: 'name' }, p.name), h('small', {}, when(p.createdAt))),
  h('td', { class: 'hide-small' }, p.phone, h('small', {}, p.email)),
  h('td', { class: 'hide-small' }, PLANS[p.plan] || p.plan || h('span', { class: 'muted' }, 'Not asked')),
  h('td', {}, h('span', { class: `status status--${status(p)}` }, LABEL[status(p)])))));
  const empty = $('#empty');
  empty.hidden = list.length > 0 && list.length <= SHOWN;
  empty.textContent = list.length > SHOWN ? `Showing ${SHOWN} of ${list.length}. Search by code, name or phone to find anyone else.`
    : !all.length ? 'No one has signed up yet. New people appear here on their own.'
      : q ? 'No one matches that. Check the code on their phone.' : 'No one here yet.';
}

// ---- one person -------------------------------------------------------------------------
function open(id) {
  note('');
  justConfirmed = null;
  openId = id;
  renderPerson();
  renderList();
  if (id) $('#person').scrollIntoView({ block: 'nearest' });
}

function renderPerson() {
  const p = people.get(openId);
  $('#person').hidden = !p;
  if (!p) return;
  const s = status(p);
  $('#p-name').textContent = p.name;
  $('#p-code').textContent = p.code;
  $('#p-info').textContent = `${p.phone}${p.verifiedAt ? ' (checked by OTP)' : ''}, ${p.email}`;
  $('#p-plan').textContent = p.plan ? `Plans: ${PLANS[p.plan] || p.plan}` : '';
  const ready = s === 'joined' && settings?.open;
  const fresh = s === 'confirmed' && justConfirmed === p.id;
  $('#verdict').className = `verdict verdict--${fresh ? 'ready' : s === 'confirmed' ? 'used' : ready ? 'ready' : 'wait'}`;
  $('#verdict').textContent = fresh ? `Confirmed. Give ${p.name} their band.` : s === 'confirmed' ? `Already used: ${when(p.confirmedAt)}${p.confirmedBy ? `, by ${p.confirmedBy}` : ''}.`
    : s === 'unfinished' ? `Not finished: ${p.followed} of 2 Instagram pages ticked. They can't see a code yet.`
      : ready ? 'Good to go. Check the name with them.' : 'On the waitlist. Codes are not open yet (see Settings).';
  $('#confirm').hidden = !ready;
  $('#p-actions').replaceChildren(s === 'confirmed'
    ? confirmButton('Undo confirmation', 'Tap again to undo', () => send('DELETE', `/admin/api/people/${p.id}/confirm`))
    : confirmButton('Remove this person', 'Tap again to remove', () => send('DELETE', `/admin/api/people/${p.id}`)));
}

async function confirm() {
  const p = people.get(openId);
  if (!p || $('#confirm').hidden || $('#confirm').disabled) return;
  $('#confirm').disabled = true;
  note('Saving');
  const r = await send('POST', `/admin/api/people/${p.id}/confirm`, {});
  $('#confirm').disabled = false;
  if (!r.ok) {
    // Named and kept on screen: staff may already be on the next person.
    const why = r.status === 409 || r.status === 404 ? r.data.error : 'No reply from the site, so it may or may not be saved. Look at their status before giving a band.';
    $('#alert-text').textContent = `${p.name} (${p.code}): ${why}`;
    $('#alert').hidden = false;
  }
  if (openId !== p.id) { check(); return; }
  if (r.ok) justConfirmed = p.id;
  note('');
  renderPerson();
  // Ready for the next code: typing replaces this one.
  $('#find').focus();
  $('#find').select();
  check();
}
$('#confirm').addEventListener('click', confirm);
$('#alert-close').addEventListener('click', () => { $('#alert').hidden = true; $('#find').focus(); });

const byCode = (q) => [...people.values()].find((p) => p.code === q);
$('#find').addEventListener('input', () => {
  const hit = byCode($('#find').value.trim());
  // A half-typed or different code must never leave the last person open to be confirmed.
  if (hit) open(hit.id); else open(null);
});
$('#find').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (byCode($('#find').value.trim())?.id === openId) confirm(); } });
for (const b of document.querySelectorAll('[data-filter]')) {
  b.addEventListener('click', () => {
    filter = b.dataset.filter;
    $('#find').value = '';
    for (const x of document.querySelectorAll('[data-filter]')) x.setAttribute('aria-pressed', String(x === b));
    renderList();
  });
}

// ---- settings ---------------------------------------------------------------------------
const form = $('#settings-tab');
const IST = 5.5 * 3600 * 1000;
const toField = (iso) => new Date(new Date(iso).getTime() + IST).toISOString().slice(0, 16);

function renderSettings() {
  $('#phase').textContent = settings.open ? 'Codes are open' : settings.phase === 'auto' ? `Waitlist until ${when(settings.opensAt)}` : 'Waitlist only';
  $('#phase').classList.toggle('on', settings.open);
  if (settingsTouched) return;
  form.elements.phase.value = settings.phase;
  form.elements.opensAt.value = toField(settings.opensAt);
  form.elements.askPlan.checked = settings.askPlan;
  form.elements.showContest.checked = settings.showContest;
  form.elements.askOtp.checked = settings.askOtp;
}
form.addEventListener('input', () => { settingsTouched = true; note('Not saved yet.', false, $('#settings-note')); });
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = form.elements;
  const out = $('#settings-note');
  if (!f.opensAt.value) { note('Choose the date and time codes open.', true, out); return; }
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  const r = await send('PUT', '/admin/api/settings', {
    phase: f.phase.value, askPlan: f.askPlan.checked, showContest: f.showContest.checked, askOtp: f.askOtp.checked, opensAt: new Date(`${f.opensAt.value}:00+05:30`).toISOString()
  });
  button.disabled = false;
  if (!r.ok) { note(r.data.error || 'Not saved. Try again.', true, out); return; }
  settingsTouched = false;
  settings = r.data;
  renderSettings();
  renderPerson();
  note('Saved.', false, out);
});

for (const tab of document.querySelectorAll('[data-tab]')) {
  tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll('[data-tab]')) {
      t.setAttribute('aria-selected', String(t === tab));
      document.getElementById(t.dataset.tab).hidden = t !== tab;
    }
  });
}
$('#sign-out').addEventListener('click', async () => { await send('POST', '/admin/api/logout'); location.href = '/admin/login'; });

// ---- live feed --------------------------------------------------------------------------
const check = live('/admin/api/changes', 2500, {
  onData(data, first) {
    const before = JSON.stringify(settings);
    const chosen = (s) => s && JSON.stringify([s.phase, s.askPlan, s.showContest, s.askOtp, s.opensAt]);
    if (settingsTouched && settings && chosen(settings) !== chosen(data.settings)) {
      settingsTouched = false; // never save an old form over someone else's change
      note('Someone else just changed the settings. These are theirs now.', true, $('#settings-note'));
    }
    settings = data.settings;
    for (const p of data.people) {
      if (p.removed) { people.delete(p.id); continue; }
      if (!first && !people.has(p.id)) arrived.set(p.id, Date.now());
      people.set(p.id, p);
    }
    const settingsChanged = JSON.stringify(settings) !== before;
    if (settingsChanged) renderSettings();
    if (!first && !data.people.length && !settingsChanged) return;
    if (openId && !people.has(openId)) openId = null;
    // Someone may have typed the code before that person reached this screen.
    const hit = byCode($('#find').value.trim());
    if (hit && !openId) open(hit.id); else { renderPerson(); renderList(); }
  },
  onStatus(r) {
    if (r.status === 401) { location.href = '/admin/login'; return; }
    $('#live').classList.toggle('down', !r.ok);
    $('#live').textContent = r.ok ? 'Live' : 'Reconnecting';
  }
});
