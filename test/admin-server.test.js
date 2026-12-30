const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');

function makeMockFetch() {
  return async (url) => {
    const body = url.includes('/health')
      ? { status: 'ok' }
      : url.includes('/app/config')
      ? { config: { latestVersion: '1.3.0', minVersion: '1.0.0', apkUrl: 'https://example.com/app.apk' } }
      : url.includes('/api/v1/licenses')
      ? { licenses: [{ key: 'IGPRO-AAAA-BBBB-CCCC', deviceCount: 1, maxDevices: 2, revoked: false }] }
      : { totalLicenses: 12, activeDevices: 19, stats: { totalDevices: 40, totalReceipts: 11 } };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(body),
    };
  };
}

test('standalone instagrab-admin-server auth, aggregation, and mobile release proxy', async () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    ADMIN_PANEL_PASSWORD: 'test-admin-password',
    SESSION_SECRET: 'test-session-secret',
    INSTAGRAB_BACKEND_API_KEY: 'k1',
    USDT_SERVER_API_KEY: 'k2',
    RECEIPTS_SERVER_API_KEY: 'k3',
    MOBILE_BACKEND_API_KEY: 'k4',
  });
  const app = createApp(config, { fetchImpl: makeMockFetch() });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Public health
    const h = await fetch(`${base}/health`);
    assert.equal(h.status, 200);
    const hj = await h.json();
    assert.equal(hj.service, 'instagrab-admin-server');

    // 2. Unauthenticated /api/overview must be 401
    const unauth = await fetch(`${base}/api/overview`);
    assert.equal(unauth.status, 401);

    // 3. Wrong password rejected
    const badLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    // 4. Valid login sets HttpOnly cookie
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-admin-password' }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.match(cookie, /^ig_admin_session=/);

    // 5. Overview aggregates all 4 mocked services
    const ov = await fetch(`${base}/api/overview`, { headers: { Cookie: cookie } });
    assert.equal(ov.status, 200);
    const ovj = await ov.json();
    assert.equal(ovj.instagrab.ok, true);
    assert.equal(ovj.mobile.ok, true);
    assert.equal(ovj.instagrab.data.totalLicenses, 12);

    // 6. Services health returns 4 entries
    const sh = await fetch(`${base}/api/services/health`, { headers: { Cookie: cookie } });
    assert.equal(sh.status, 200);
    const shj = await sh.json();
    assert.equal(shj.services.length, 4);

    // 7. Mobile release config proxy
    const mc = await fetch(`${base}/api/mobile/config`, { headers: { Cookie: cookie } });
    assert.equal(mc.status, 200);
    const mcj = await mc.json();
    assert.equal(mcj.config.latestVersion, '1.3.0');
  } finally {
    server.close();
  }
});
