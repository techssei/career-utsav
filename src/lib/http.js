'use strict';
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** The ?rev= a poller last saw; 0 means "send everything". */
const revParam = (req) => (/^\d{1,15}$/.test(req.query.rev) ? Number(req.query.rev) : 0);

module.exports = { wrap, revParam };
