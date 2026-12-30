const crypto = require('crypto');

const SESSION_COOKIE = 'ig_admin_session';

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookies(header) {
  const out = {};
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function signSession(secret, ttlMs) {
  const exp = Date.now() + ttlMs;
  const payload = Buffer.from(JSON.stringify({ exp, r: crypto.randomBytes(8).toString('hex') })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token, secret) {
  if (!token || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number(parsed.exp) > Date.now();
  } catch {
    return false;
  }
}

function isAuthenticated(req, config) {
  const authHeader = req.get('authorization') || '';
  if (authHeader.startsWith('Bearer ') && config.adminServerApiKey) {
    if (safeEqual(authHeader.slice(7).trim(), config.adminServerApiKey)) {
      return true;
    }
  }
  const cookies = parseCookies(req.get('cookie'));
  return verifySession(cookies[SESSION_COOKIE], config.sessionSecret);
}

function requireAdminAuth(config) {
  return (req, res, next) => {
    if (!config.adminPanelPassword && !config.adminServerApiKey) {
      return res.status(503).json({
        error: 'NOT_CONFIGURED',
        message: 'Set ADMIN_PANEL_PASSWORD on instagrab-admin-server to enable sign-in.',
      });
    }
    if (!isAuthenticated(req, config)) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Please sign in first.' });
    }
    return next();
  };
}

function setSessionCookie(res, token, config) {
  const maxAge = Math.floor(config.sessionTtlMs / 1000);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (config.isProduction) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, config) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', 'SameSite=Lax'];
  if (config.isProduction) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createSimpleRateLimiter({ windowMs = 60_000, max = 15 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const rec = hits.get(key) || { count: 0, resetAt: now + windowMs };
    if (now > rec.resetAt) {
      rec.count = 0;
      rec.resetAt = now + windowMs;
    }
    rec.count += 1;
    hits.set(key, rec);
    if (rec.count > max) {
      return res.status(429).json({ error: 'RATE_LIMITED', message: 'Too many attempts. Try again shortly.' });
    }
    return next();
  };
}

module.exports = {
  SESSION_COOKIE,
  safeEqual,
  signSession,
  verifySession,
  isAuthenticated,
  requireAdminAuth,
  setSessionCookie,
  clearSessionCookie,
  createSimpleRateLimiter,
};
