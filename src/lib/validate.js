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

const text = (max) => z.string().trim().max(max, `Keep this under ${max} characters.`);

const registration = z.object({
  name: z.string('Enter your name.').transform((s) => s.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(2, 'Enter your name.').max(80, 'Use a shorter name (80 characters at most).')),
  phone: z.any().transform((value, ctx) => {
    const p = phone(value);
    if (!p) ctx.addIssue({ code: 'custom', message: 'Enter a 10-digit Indian mobile number.' });
    return p;
  }),
  email: z.string('Enter your email address.').trim().toLowerCase().max(200, 'Use a shorter email address.')
    .pipe(z.email('Enter a full email address, like name@example.com.')),
  role: z.enum(['student', 'parent'], 'Choose student or parent.')
});

const id = z.number().int().positive().max(2147483647);

const game = z.object({
  name: text(60).min(1, 'Give the game a name.'),
  description: text(240).default(''),
  afterText: text(400).default(''),
  maxScore: z.number('Enter the highest possible score.').min(1, 'The highest score must be at least 1.').max(99999, 'Use a lower number.'),
  position: z.number().int().min(0).max(999).default(0),
  active: z.boolean().default(true)
});

const play = z.object({
  requestId: z.uuid(),
  playerId: id,
  gameId: id,
  score: z.number('Enter a score.').min(0, 'A score can\'t be below 0.').max(99999, 'That score is too high.')
});

/** Returns { data } or { errors: { field: message } }. */
function check(schema, body) {
  const r = schema.safeParse(body === undefined ? {} : body);
  if (r.success) return { data: r.data };
  const errors = {};
  for (const i of r.error.issues) errors[i.path[0] ?? 'form'] ??= i.message;
  return { errors };
}

module.exports = { check, phone, registration, game, play, id };
