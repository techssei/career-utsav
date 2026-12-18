'use strict';
const crypto = require('crypto');

const CODE_CHARS = '23456789ABCDEFGHJKNPQRSTUXYZ'; // no 0/O/1/I/L/M/W/V: easy to read out, type and tell apart

function randomCode(len = 4) {
  let s = '';
  const buf = crypto.randomBytes(len);
  for (let i = 0; i < len; i++) s += CODE_CHARS[buf[i] % CODE_CHARS.length];
  return s;
}
const randomToken = () => crypto.randomBytes(18).toString('base64url');
const randomId = () => crypto.randomBytes(6).toString('hex');

// Small seeded RNG so both players in a head-to-head match get the same shuffles.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normMobile(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
function normEmail(raw) {
  const e = String(raw || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120 ? e : null;
}
function cleanName(raw) {
  const n = String(raw || '').replace(/[<>"`\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
  return n.length >= 2 && n.length <= 40 ? n : null;
}
const normCode = (c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

// Very small blocklist so a rude name never reaches the big TV. Host can also hide anyone.
const BLOCK = ['fuck', 'shit', 'bitch', 'asshole', 'bastard', 'dick', 'pussy', 'cock', 'slut', 'whore', 'nigg',
  'madarchod', 'maderchod', 'bhenchod', 'behenchod', 'chutiya', 'gandu', 'lund', 'randi', 'harami', 'bhosd', 'saala', 'sex', 'porn'];
const squash = (s) => s.toLowerCase().replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1');
function isRude(name) {
  const s = squash(name);
  return BLOCK.some((b) => s.includes(squash(b)));
}

// "Aarav Sharma" -> "Aarav S."
function displayName(p) {
  if (!p || p.hidden || isRude(p.name)) return 'Player'; // not the code: codes stay off public screens
  const parts = p.name.split(' ').filter(Boolean);
  const first = parts[0].slice(0, 14);
  const last = parts.length > 1 ? ` ${parts[parts.length - 1][0].toUpperCase()}.` : '';
  return first + last;
}

function istStamp(ts = Date.now()) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
  return f.format(new Date(ts)).replace(',', '');
}

function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection from names
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

module.exports = { randomCode, randomToken, randomId, mulberry32, shuffle, normMobile, normEmail, cleanName, normCode, isRude, displayName, istStamp, toCsv };
