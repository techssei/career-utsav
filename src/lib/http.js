'use strict';
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** "Aarav Kumar Shah" -> "Aarav S." Public screens never show a full name. */
function publicName(name) {
  if (require('../games/util').isRude(name)) return 'Player';
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${[...parts.at(-1)][0].toUpperCase()}.` : parts[0];
}

/** The ?rev= a poller last saw; 0 means "send everything". */
const revParam = (req) => (/^\d{1,15}$/.test(req.query.rev) ? Number(req.query.rev) : 0);

module.exports = { wrap, publicName, revParam };
