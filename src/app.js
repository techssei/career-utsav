'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const nunjucks = require('nunjucks');
const pinoHttp = require('pino-http');
const config = require('./config');
const log = require('./lib/log');
const content = require('./content');
const { pool } = require('./db/pool');

const isApi = (url) => url.split('?')[0].includes('/api/');

function createApp() {
  const app = express();
  app.set('trust proxy', /^\d+$/.test(config.TRUST_PROXY) ? Number(config.TRUST_PROXY) : config.TRUST_PROXY);
  app.disable('x-powered-by');
  const env = nunjucks.configure(path.join(__dirname, '..', 'views'), { autoescape: true, express: app, noCache: !config.isProd });
  env.addGlobal('content', content);
  app.set('view engine', 'njk');

  app.use(pinoHttp({
    logger: log,
    genReqId: () => crypto.randomUUID(),
    // Polls would drown everything else out.
    autoLogging: { ignore: (req) => req.url.startsWith('/static') || req.url === '/healthz' || (req.method === 'GET' && isApi(req.url)) },
    serializers: {
      // Pass links are private to the player.
      req: (req) => ({ id: req.id, method: req.method, url: req.url.replace(/\/(p|pass)\/[^/?]+/, '/$1/:token') }),
      res: (res) => ({ statusCode: res.statusCode })
    }
  }));
  const strict = {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:'],
    connectSrc: ["'self'"],
    frameAncestors: ["'none'"],
    formAction: ["'self'"],
    upgradeInsecureRequests: config.isProd ? [] : null
  };
  app.use(helmet({ contentSecurityPolicy: { directives: strict }, referrerPolicy: { policy: 'same-origin' } }));
  // The public Umang pages also load Google Tag Manager and the Meta pixel (public/js/tracking.js). The GTM
  // container (the website's, GTM-P26SHGQD) runs tags the marketing team adds there: Google Ads, Bing, LinkedIn,
  // custom HTML. Those come from many hosts and run inline code, so these two pages allow any https source and
  // inline scripts. They show nobody else's data. Everything else, the admin above all (it shows every phone
  // number), keeps the strict policy: no inline scripts, nothing from other sites.
  const tracking = helmet.contentSecurityPolicy({
    directives: {
      ...strict,
      scriptSrc: ["'self'", "'unsafe-inline'", 'https:'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'", 'https:'],
      frameSrc: ['https:']
    }
  });
  app.get(['/', '/p/:token'], tracking);
  // Reached by QR code only: keep every page out of search results.
  app.use((_req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });

  // Short cache: copy and styles will change during the event.
  app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: config.isProd ? '5m' : 0 }));
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.get('/readyz', async (_req, res) => {
    try {
      await pool.query('SELECT rev FROM app_state');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(express.json({ limit: '20kb' }));
  app.use('/admin', require('./routes/admin'));
  // Old career fair links and QR codes land on the Umang page.
  app.get(['/play', '/play/*', '/leaderboard'], (_req, res) => res.redirect(302, '/'));
  app.use('/', require('./routes/public'));

  app.use((req, res) => fail(req, res, 404, 'This page does not exist. If you were looking for your code, sign up again with the same phone number and email.'));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) req.log.error({ err }, 'unhandled error');
    fail(req, res, status, status >= 500 ? 'Something went wrong on our side. Try again in a minute.' : 'That request could not be read. Reload the page and try again.');
  });
  return app;
}

function fail(req, res, status, message) {
  if (isApi(req.originalUrl)) return res.status(status).json({ error: message });
  res.status(status).render('error.njk', { message });
}

module.exports = { createApp };
