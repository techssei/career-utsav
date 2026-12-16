'use strict';
// Validated configuration. Fails on boot if something required is missing.
require('dotenv').config();
const { z } = require('zod');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3100),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  // Encrypts the connection but does not verify the server certificate.
  DATABASE_SSL: z.string().optional().transform((v) => v === 'true' || v === '1'),
  PG_POOL_MAX: z.coerce.number().int().positive().default(10),
  PG_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  TRUST_PROXY: z.string().default('loopback')
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error(`Invalid configuration:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  process.exit(1);
}
const config = parsed.data;
config.isProd = config.NODE_ENV === 'production';
config.isTest = config.NODE_ENV === 'test';
module.exports = config;
