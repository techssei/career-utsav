'use strict';
const { z } = require('zod');

/** Indian mobile to 10 digits, or null. Only strips 91/0 when there are extra digits: many
 *  real numbers start with 91. */
function phone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

const { plans } = require('../content');
const signup = z.object({
  name: z.string('Enter your name.').transform((s) => s.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(2, 'Enter your name.').max(80, 'Use a shorter name (80 characters at most).')),
  phone: z.any().transform((value, ctx) => {
    const p = phone(value);
    if (!p) ctx.addIssue({ code: 'custom', message: 'Enter a 10-digit Indian mobile number.' });
    return p;
  }),
  email: z.string('Enter your email address.').trim().toLowerCase().max(200, 'Use a shorter email address.')
    .pipe(z.email('Enter a full email address, like name@example.com.')),
  // Missing when the question was not on the page, '' when it was left blank.
  plan: z.enum(plans.map((p) => p.id), 'Pick the one that fits best.').optional()
});

const eventSettings = z.object({
  askPlan: z.boolean(),
  showContest: z.boolean(),
  phase: z.enum(['auto', 'waitlist', 'open']),
  opensAt: z.iso.datetime('Choose the date and time codes open.')
});

/** Returns { data } or { errors: { field: message } }. */
function check(schema, body) {
  const r = schema.safeParse(body === undefined ? {} : body);
  if (r.success) return { data: r.data };
  const errors = {};
  for (const i of r.error.issues) errors[i.path[0] ?? 'form'] ??= i.message;
  return { errors };
}

module.exports = { check, phone, signup, eventSettings };
