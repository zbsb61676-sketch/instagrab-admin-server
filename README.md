# InstaGrab Admin Server

Standalone **unified Admin Command Center** (5th independent microservice) for managing all 4 InstaGrab services from one secure dashboard:

- **Overview** — Aggregates live metrics from `instagrab-backend`, `usdt-payment-verifier`, `receipts-data-server`, and `instagrab-mobile-backend`.
- **Mobile Releases** — 1-click form to update `latestVersion`, `minVersion`, `apkUrl`, `releaseNotes`, `priceLabel`, and `maintenanceMode` on `instagrab-mobile-backend` (no SQL needed!).
- **Licenses** — View recent `IGPRO-` keys, issue manual keys, reset device seats, and revoke/restore keys.
- **Services Health** — Live ping latency & status of all 4 upstream services.

## Local run
```powershell
npm.cmd install
copy .env.example .env
npm.cmd start
```

## Tests
```powershell
npm.cmd test
```

## Security
- All upstream API keys live strictly in server-side env vars (never exposed to the browser).
- Web UI uses an HMAC-signed `HttpOnly; SameSite=Lax` cookie session (`ADMIN_PANEL_PASSWORD`).
- Strict CSP (`default-src 'self'`), zero inline scripts or styles.
