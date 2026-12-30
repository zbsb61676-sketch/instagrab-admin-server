async function requestJson(url, { method = 'GET', apiKey = '', body = null, timeoutMs = 8000, fetchImpl = fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  try {
    const headers = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const opts = { method, headers, signal: controller.signal };
    if (body !== null) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetchImpl(url, opts);
    const latencyMs = Date.now() - start;
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 300) };
    }
    return {
      ok: res.ok,
      status: res.status,
      latencyMs,
      data,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - start,
      error: err.name === 'AbortError' ? 'Timeout' : err.message || 'Network error',
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { requestJson };
