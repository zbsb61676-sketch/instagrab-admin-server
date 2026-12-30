const crypto = require('crypto');

function loadConfig(env = process.env) {
  const port = Number(env.PORT || 7000);
  const nodeEnv = env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const sessionSecret =
    env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

  return {
    port,
    nodeEnv,
    isProduction,
    adminPanelPassword: (env.ADMIN_PANEL_PASSWORD || '').trim(),
    adminServerApiKey: (env.ADMIN_SERVER_API_KEY || '').trim(),
    sessionSecret,
    sessionTtlMs: Number(env.SESSION_TTL_MS || 12 * 60 * 60 * 1000),
    services: {
      instagrab: {
        name: 'InstaGrab Backend',
        url: (env.INSTAGRAB_BACKEND_URL || 'https://instagrab.whatsaapapiservice.in').replace(/\/+$/, ''),
        apiKey: (env.INSTAGRAB_BACKEND_API_KEY || '').trim(),
      },
      usdt: {
        name: 'USDT Payment Verifier',
        url: (env.USDT_SERVER_URL || 'https://usdt-payment-verifier.onrender.com').replace(/\/+$/, ''),
        apiKey: (env.USDT_SERVER_API_KEY || '').trim(),
      },
      receipts: {
        name: 'Receipts & Data Server',
        url: (env.RECEIPTS_SERVER_URL || 'https://receipts-data-server.onrender.com').replace(/\/+$/, ''),
        apiKey: (env.RECEIPTS_SERVER_API_KEY || '').trim(),
      },
      mobile: {
        name: 'Mobile Backend',
        url: (env.MOBILE_BACKEND_URL || 'https://instagrab-mobile-backend.onrender.com').replace(/\/+$/, ''),
        apiKey: (env.MOBILE_BACKEND_API_KEY || '').trim(),
      },
      rewards: {
        name: 'Rewards & Affiliate Server',
        url: (env.REWARDS_SERVER_URL || 'https://instagrab-rewards-server.onrender.com').replace(/\/+$/, ''),
        apiKey: (env.REWARDS_SERVER_API_KEY || '').trim(),
      },
    },
  };
}

module.exports = { loadConfig };
