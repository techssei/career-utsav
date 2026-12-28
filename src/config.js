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
  // SMS OTPs through Exotel, the first choice. Only the key and token are secret. The other values are the
  // DLT registration that the operator checks on every message: they must match it exactly or it is blocked.
  EXOTEL_API_KEY: z.string().optional(),
  EXOTEL_API_TOKEN: z.string().optional(),
  EXOTEL_ACCOUNT_SID: z.string().regex(/^[\w-]+$/, 'EXOTEL_ACCOUNT_SID: letters, digits, - and _ only').default('ssei62'),
  EXOTEL_SUBDOMAIN: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i, 'EXOTEL_SUBDOMAIN: a host name like api.exotel.com').default('api.exotel.com'),
  EXOTEL_SENDER_ID: z.string().default('SSEIED'),
  EXOTEL_DLT_ENTITY_ID: z.string().default('1201178378590097903'),
  EXOTEL_DLT_TEMPLATE_ID: z.string().default('1207178402645853980'),
  // WhatsApp OTPs through Gupshup: the backup when Exotel is not set up or fails. All four, or it is not used.
  GUPSHUP_API_KEY: z.string().optional(),
  GUPSHUP_APP_NAME: z.string().optional(),
  GUPSHUP_SOURCE: z.string().optional(),
  GUPSHUP_OTP_TEMPLATE_ID: z.string().optional(),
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
