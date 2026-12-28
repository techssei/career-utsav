'use strict';
// Checks that a phone number belongs to the person: a 6-digit OTP by SMS through Exotel (DLT registered),
// or on WhatsApp through Gupshup when Exotel is not set up or fails.
// https://developer.exotel.com/api/sms  https://docs.gupshup.io/reference/sending-authentication-template
const crypto = require('crypto');
const config = require('./config');
const { query } = require('./db/pool');
const limit = require('./lib/limit');

const TRIES = 5;
const EXPIRY_MIN = 10; // must match the approved SMS template: "This OTP is valid for 10 minutes."
const TOKEN_MS = 2 * 60 * 60 * 1000; // time to finish the form after the OTP

// Read on every call (not once at start-up), so a setting is never stale.
const exotelReady = () => !!(config.EXOTEL_API_KEY && config.EXOTEL_API_TOKEN && config.EXOTEL_ACCOUNT_SID && config.EXOTEL_SUBDOMAIN
  && config.EXOTEL_SENDER_ID && config.EXOTEL_DLT_ENTITY_ID && config.EXOTEL_DLT_TEMPLATE_ID);
const gupshupReady = () => !!(config.GUPSHUP_API_KEY && config.GUPSHUP_APP_NAME && config.GUPSHUP_SOURCE && config.GUPSHUP_OTP_TEMPLATE_ID);

const sign = (text) => crypto.createHmac('sha256', config.SESSION_SECRET).update(text).digest('base64url');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The approved DLT template (1207178402645853980), word for word: the operator blocks any other text.
 *  As registered in Exotel (SMS Templates), with a blank line between each line. */
const smsText = (code) => `Dear Customer,\n\nYour SSEI verification code is ${code}.\n\nThis OTP is valid for ${EXPIRY_MIN} minutes. Please do not share it with anyone.\n\n- Sanjay Saraf Education Institute (SSEI)`;

/** Exotel only says it took the message: delivery reports come later, in the Exotel dashboard. */
async function viaExotel(phone, code) {
  const url = `https://${config.EXOTEL_SUBDOMAIN}/v1/Accounts/${encodeURIComponent(config.EXOTEL_ACCOUNT_SID)}/Sms/send.json`;
  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.EXOTEL_API_KEY}:${config.EXOTEL_API_TOKEN}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      From: config.EXOTEL_SENDER_ID,
      To: `+91${phone}`,
      Body: smsText(code),
      DltEntityId: config.EXOTEL_DLT_ENTITY_ID,
      DltTemplateId: config.EXOTEL_DLT_TEMPLATE_ID,
      SmsType: 'transactional',
      Priority: 'high'
    })
  });
  const data = await res.json().catch(() => ({}));
  const sms = data.SMSMessage || {};
  if (!res.ok || data.RestException || !sms.Sid || /^failed/i.test(sms.Status || '')) {
    const why = data.RestException ? data.RestException.Message : sms.DetailedStatus || sms.Status || '';
    throw new Error(`Exotel ${res.status}: ${String(why).slice(0, 300)}`);
  }
  return sms.Sid;
}

/** Gupshup only says it accepted the message. A number without WhatsApp still gets "accepted". */
async function viaGupshup(phone, code) {
  const res = await fetch('https://api.gupshup.io/wa/api/v1/template/msg', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { apikey: config.GUPSHUP_API_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      channel: 'whatsapp',
      source: config.GUPSHUP_SOURCE.replace(/\D/g, ''),
      'src.name': config.GUPSHUP_APP_NAME,
      destination: `91${phone}`,
      // Twice: once for the message, once for its Copy code button.
      template: JSON.stringify({ id: config.GUPSHUP_OTP_TEMPLATE_ID, params: [code, code] })
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.status === 'error') {
    throw new Error(`Gupshup ${res.status}: ${typeof data.message === 'string' ? data.message : JSON.stringify(data.message || '')}`);
  }
  return data.messageId;
}

/** SMS first; WhatsApp if SMS can't be sent. Returns the channel that took it. */
async function deliver(phone, code, log) {
  if (exotelReady()) {
    try {
      await viaExotel(phone, code);
      return 'sms';
    } catch (err) {
      if (!gupshupReady()) throw err;
      if (log) log.warn({ err }, 'Exotel OTP failed, sending on WhatsApp');
    }
  }
  await viaGupshup(phone, code);
  return 'whatsapp';
}

/** { channel } once sent, or { error, status } to show the student. */
async function send(phone, ip, log) {
  if (await limit.count(`otp:${phone}`, 3, 600)) return { status: 429, error: 'We\'ve sent this number 3 OTPs already. Wait 10 minutes and try again.' };
  // High on purpose: everyone on the office Wi-Fi shares one address.
  if (await limit.count(`otp-ip:${ip}`, 300, 600)) return { status: 429, error: 'Too many OTPs from this network. Wait a few minutes and try again.' };
  // Every OTP is a paid message: a ceiling for the whole site, so a script can't run up the bill.
  if (await limit.count('otp-all', 3000, 3600)) return { status: 429, error: 'We\'re sending a lot of OTPs right now. Wait a few minutes and try again.' };
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await query(`INSERT INTO otps (phone, hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))
    ON CONFLICT (phone) DO UPDATE SET hash = EXCLUDED.hash, tries = 0, expires_at = EXCLUDED.expires_at`, [phone, sign(`otp:${phone}:${code}`), EXPIRY_MIN]);
  return { channel: await deliver(phone, code, log) };
}

/** A token tied to this phone, or null. The try is counted before comparing, so parallel guesses can't get extra ones. */
async function verify(phone, code) {
  const r = await query('UPDATE otps SET tries = tries + 1 WHERE phone = $1 AND expires_at > now() AND tries < $2 RETURNING hash', [phone, TRIES]);
  if (!r.rows[0] || !same(r.rows[0].hash, sign(`otp:${phone}:${code}`))) return null;
  await query('DELETE FROM otps WHERE phone = $1', [phone]);
  const until = String(Date.now() + TOKEN_MS);
  return `${until}.${sign(`phone:${phone}:${until}`)}`;
}

function checkToken(phone, token) {
  const [until, mac] = String(token || '').split('.');
  return !!mac && Number(until) > Date.now() && same(mac, sign(`phone:${phone}:${until}`));
}

module.exports = {
  /** True when OTPs can be sent at all: Exotel or Gupshup is set up. */
  get configured() { return exotelReady() || gupshupReady(); },
  get channel() { return exotelReady() ? 'sms' : gupshupReady() ? 'whatsapp' : null; },
  /** True when WhatsApp stands behind SMS. */
  get backup() { return exotelReady() && gupshupReady(); },
  EXPIRY_MIN, smsText, send, verify, checkToken
};
