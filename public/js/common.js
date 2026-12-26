// Shared by every page. Text always goes in as text, never as HTML: names come from strangers.

/** h('li', { class: 'you' }, 'text', childNode) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.filter((c) => c != null && c !== false));
  return el;
}

export const $ = (sel) => document.querySelector(sel);

/** JSON request. Never throws: { ok, status, data }. status 0 means no connection. */
export async function send(method, url, body) {
  // Not AbortSignal.timeout: iPhones on iOS 15 and older Androids don't have it.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 15000);
  try {
    const res = await fetch(url, {
      method,
      headers: { 'X-Utsav-Admin': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: stop.signal
    });
    const data = res.status === 204 ? null : await res.json().catch(() => ({}));
    // The host's own error pages aren't JSON.
    if (!res.ok && !data.error && !data.errors) data.error = 'The site is busy. Wait a few seconds and try again.';
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'No connection. Check the internet and try again.' } };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keeps a screen live. Asks for changes every `every` ms, only while the tab is visible, and
 * one request at a time. Returns a function that checks right away.
 */
export function live(url, every, { rev = 0, onData, onStatus = () => {} }) {
  let timer;
  let busy = false;
  let again = false;
  async function tick() {
    if (busy) { again = true; return; }
    clearTimeout(timer);
    if (document.hidden) return; // visibilitychange restarts it
    busy = true;
    const r = await send('GET', `${url}?rev=${rev}`);
    busy = false;
    onStatus(r);
    if (r.ok && r.data) {
      onData(r.data, rev === 0);
      rev = r.data.rev;
    }
    if (r.status === 401 || r.status === 404) return; // signed out or removed: stop asking
    if (again) { again = false; tick(); return; }
    timer = setTimeout(tick, every);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  window.addEventListener('online', tick);
  if (rev === 0) tick(); else timer = setTimeout(tick, every);
  return tick;
}
