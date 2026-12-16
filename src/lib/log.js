'use strict';
const pino = require('pino');

const level = process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info');

// Structured JSON logs. Never log full lead payloads at info level: they contain PII.
module.exports = pino({
  level,
  redact: {
    paths: ['req.headers.cookie', 'req.headers.authorization', '*.phone', '*.email', '*.password', 'accessKey', 'secretKey'],
    censor: '[redacted]'
  }
});
