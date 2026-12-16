'use strict';
// Vercel entry: the whole site runs as one function (see vercel.json). Run migrations
// separately (`npm run migrate`) before a deploy, not on every cold start.
module.exports = require('../src/app').createApp();
