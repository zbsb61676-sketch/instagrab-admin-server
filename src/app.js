const path = require('path');
const express = require('express');
const helmet = require('helmet');
const {
  safeEqual,
  signSession,
  isAuthenticated,
  requireAdminAuth,
  setSessionCookie,
  clearSessionCookie,
  createSimpleRateLimiter,
} = require('./auth');
const { requestJson } = require('./upstream');

function createApp(config, { fetchImpl = fetch } = {}) {
  const app = express();
  const publicDir = path.join(__dirname, '..', 'public');

  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use('/static', express.static(publicDir));

  // Public health check
  app.get('/health', (_req, res) => {
    res.json({
      service: 'instagrab-admin-server',
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      configured: Boolean(config.adminPanelPassword || config.adminServerApiKey),
      upstreams: {
        instagrab: Boolean(config.services.instagrab.apiKey),
        usdt: Boolean(config.services.usdt.apiKey),
        receipts: Boolean(config.services.receipts.apiKey),
        mobile: Boolean(config.services.mobile.apiKey),
        rewards: Boolean(config.services.rewards.apiKey),
      },
    });
  });

  // Web UI shell
  app.get('/', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));

  // Session auth routes
  const loginLimiter = createSimpleRateLimiter({ windowMs: 60_000, max: 12 });
  app.get('/api/session', (req, res) => {
    res.json({
      authenticated: isAuthenticated(req, config),
      passwordConfigured: Boolean(config.adminPanelPassword),
    });
  });

  app.post('/api/auth/login', loginLimiter, (req, res) => {
    if (!config.adminPanelPassword) {
      return res.status(503).json({
        error: 'NOT_CONFIGURED',
        message: 'ADMIN_PANEL_PASSWORD is not configured on the server.',
      });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!safeEqual(password, config.adminPanelPassword)) {
      return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Wrong password.' });
    }
    const token = signSession(config.sessionSecret, config.sessionTtlMs);
    setSessionCookie(res, token, config);
    return res.json({ authenticated: true });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res, config);
    res.json({ authenticated: false });
  });

  // Protected API router
  const api = express.Router();
  api.use(requireAdminAuth(config));

  api.get('/services/health', async (_req, res) => {
    const entries = Object.entries(config.services);
    const results = await Promise.all(
      entries.map(async ([id, svc]) => {
        const resp = await requestJson(`${svc.url}/health`, { fetchImpl });
        return {
          id,
          name: svc.name,
          url: svc.url,
          ok: resp.ok,
          status: resp.status,
          latencyMs: resp.latencyMs,
          error: resp.error || null,
          keyConfigured: Boolean(svc.apiKey),
          details: resp.ok ? resp.data : null,
        };
      })
    );
    res.json({ services: results, checkedAt: new Date().toISOString() });
  });

  api.get('/overview', async (_req, res) => {
    const s = config.services;
    const [ig, usdt, receipts, mobile, rewards, statusData] = await Promise.all([
      s.instagrab.apiKey
        ? requestJson(`${s.instagrab.url}/api/v1/overview`, { apiKey: s.instagrab.apiKey, fetchImpl })
        : Promise.resolve({ ok: false, status: 0, error: 'Missing INSTAGRAB_BACKEND_API_KEY', data: null }),
      s.usdt.apiKey
        ? requestJson(`${s.usdt.url}/api/v1/invoices?limit=20`, { apiKey: s.usdt.apiKey, fetchImpl })
        : Promise.resolve({ ok: false, status: 0, error: 'Missing USDT_SERVER_API_KEY', data: null }),
      s.receipts.apiKey
        ? requestJson(`${s.receipts.url}/api/v1/overview`, { apiKey: s.receipts.apiKey, fetchImpl })
        : Promise.resolve({ ok: false, status: 0, error: 'Missing RECEIPTS_SERVER_API_KEY', data: null }),
      s.mobile.apiKey
        ? requestJson(`${s.mobile.url}/api/v1/overview`, { apiKey: s.mobile.apiKey, fetchImpl })
        : Promise.resolve({ ok: false, status: 0, error: 'Missing MOBILE_BACKEND_API_KEY', data: null }),
      s.rewards.apiKey
        ? requestJson(`${s.rewards.url}/api/v1/overview`, { apiKey: s.rewards.apiKey, fetchImpl })
        : Promise.resolve({ ok: false, status: 0, error: 'Missing REWARDS_SERVER_API_KEY', data: null }),
      requestJson(`${s.instagrab.url}/status/data`, { fetchImpl }),
    ]);

    res.json({
      generatedAt: new Date().toISOString(),
      instagrab: { ok: ig.ok, error: ig.error || null, data: ig.data },
      usdt: { ok: usdt.ok, error: usdt.error || null, data: usdt.data },
      receipts: { ok: receipts.ok, error: receipts.error || null, data: receipts.data },
      mobile: { ok: mobile.ok, error: mobile.error || null, data: mobile.data },
      rewards: { ok: rewards.ok, error: rewards.error || null, data: rewards.data },
      status: { ok: statusData.ok, data: statusData.data },
    });
  });

  // Mobile release manager
  api.get('/mobile/config', async (_req, res) => {
    const resp = await requestJson(`${config.services.mobile.url}/app/config`, { fetchImpl });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to load mobile config' });
  });

  api.patch('/mobile/config', async (req, res) => {
    const svc = config.services.mobile;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'MOBILE_BACKEND_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/config`, {
      method: 'PATCH',
      apiKey: svc.apiKey,
      body: req.body || {},
      fetchImpl,
    });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to update mobile config' });
  });

  api.delete('/mobile/reports/:id', async (req, res) => {
    const svc = config.services.mobile;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'MOBILE_BACKEND_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/reports/${encodeURIComponent(req.params.id)}`, {
      method: 'DELETE',
      apiKey: svc.apiKey,
      fetchImpl,
    });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Delete failed' });
  });

  // Licenses proxy (instagrab-backend)
  api.get('/licenses', async (_req, res) => {
    const svc = config.services.instagrab;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'INSTAGRAB_BACKEND_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/licenses`, { apiKey: svc.apiKey, fetchImpl });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to load licenses' });
  });

  api.post('/licenses/issue', async (req, res) => {
    const svc = config.services.instagrab;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'INSTAGRAB_BACKEND_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/licenses/issue`, {
      method: 'POST',
      apiKey: svc.apiKey,
      body: req.body || {},
      fetchImpl,
    });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to issue license' });
  });

  api.post('/licenses/:key/revoke', async (req, res) => {
    const svc = config.services.instagrab;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'INSTAGRAB_BACKEND_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/licenses/${encodeURIComponent(req.params.key)}/revoke`, {
      method: 'POST',
      apiKey: svc.apiKey,
      body: req.body || {},
      fetchImpl,
    });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to update license' });
  });

  api.post('/licenses/:key/reset-devices', async (req, res) => {
    const svc = config.services.instagrab;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'INSTAGRAB_BACKEND_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/licenses/${encodeURIComponent(req.params.key)}/reset-devices`, {
      method: 'POST',
      apiKey: svc.apiKey,
      fetchImpl,
    });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to reset devices' });
  });

  // Rewards & Affiliate Server proxy
  api.get('/rewards/partners', async (_req, res) => {
    const svc = config.services.rewards;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'REWARDS_SERVER_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/partners`, { apiKey: svc.apiKey, fetchImpl });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to load partners' });
  });

  api.get('/rewards/payouts', async (_req, res) => {
    const svc = config.services.rewards;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'REWARDS_SERVER_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/payouts`, { apiKey: svc.apiKey, fetchImpl });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to load payouts' });
  });

  api.post('/rewards/payouts/:id/status', async (req, res) => {
    const svc = config.services.rewards;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'REWARDS_SERVER_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/payouts/${encodeURIComponent(req.params.id)}/status`, {
      method: 'POST',
      apiKey: svc.apiKey,
      body: req.body || {},
      fetchImpl,
    });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to update payout' });
  });

  api.post('/rewards/credits/grant', async (req, res) => {
    const svc = config.services.rewards;
    if (!svc.apiKey) {
      return res.status(503).json({ error: 'NOT_CONFIGURED', message: 'REWARDS_SERVER_API_KEY is not set.' });
    }
    const resp = await requestJson(`${svc.url}/api/v1/credits/grant`, {
      method: 'POST',
      apiKey: svc.apiKey,
      body: req.body || {},
      fetchImpl,
    });
    return res.status(resp.ok ? 200 : resp.status || 502).json(resp.data || { error: resp.error || 'Failed to grant credits' });
  });

  app.use('/api', api);

  app.use((_req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
  app.use((err, _req, res, _next) => {
    console.error('[admin-server]', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  });

  return app;
}

module.exports = { createApp };
