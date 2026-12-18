'use strict';
// Validated configuration. Fails on boot if something required is missing.
require('dotenv').config();
const { z } = require('zod');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3100),
  // Netlify Database sets NETLIFY_DB_URL (older Netlify DB: NETLIFY_DATABASE_URL); DATABASE_URL wins.
  DATABASE_URL: z.string().min(1, 'DATABASE_URL (or NETLIFY_DATABASE_URL) is required'),
  // Encrypts the connection but does not verify the server certificate.
  DATABASE_SSL: z.string().optional().transform((v) => v === 'true' || v === '1'),
  PG_POOL_MAX: z.coerce.number().int().positive().default(10),
  PG_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  // Lets the Google Sheet read players and scores. The feed is off without it.
  SHEET_KEY: z.string().optional().refine((v) => !v || v.length >= 32, 'SHEET_KEY must be at least 32 characters'),
  // PIN for the stall host console (/play/host). The console is off without it, or if it is
  // shorter than 8 characters: it unlocks every player's phone and email.
  HOST_PIN: z.string().optional().transform((v) => {
    if (v && v.length < 8) console.error('HOST_PIN is shorter than 8 characters, so the host console is off. Use 12+ random characters.');
    return v && v.length >= 8 ? v : undefined;
  }),
  TRUST_PROXY: z.string().default('loopback')
});

const parsed = schema.safeParse({ ...process.env, DATABASE_URL: process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL || process.env.NETLIFY_DB_URL });
if (!parsed.success) {
  throw new Error(`Invalid configuration:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
}
const config = parsed.data;
config.isProd = config.NODE_ENV === 'production';
config.isTest = config.NODE_ENV === 'test';
module.exports = config;
