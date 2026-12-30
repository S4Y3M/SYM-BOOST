# SYM BOOST

A dark, mobile-responsive personal SMM dashboard with a server-side connector for a standard SMM API v2-compatible provider.

## Important setup
1. Deploy this Node.js app on a host that supports persistent storage (or configure a persistent disk for `symboost.sqlite`).
2. Set environment variables from `.env.example`.
3. **Never commit `.env` or expose `SMM_API_KEY` in browser JavaScript.**
4. Set a strong `ADMIN_PASSWORD` and `SESSION_SECRET` before making the app public.
5. Set `SMM_API_URL` and `SMM_API_KEY` from your provider dashboard. The provider must support the common API v2 actions: `services`, `add`, `status`, and `balance`.
6. Restart/redeploy the app. Sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD`.

## Current scope
- Login session, dashboard, service list, order submission, order history and status refresh.
- The provider API is called only by the server.
- Add-funds/payment gateway is intentionally not enabled. Connect a real payment gateway with server-side webhook/signature verification before accepting deposits.
- The panel does not create social engagement itself. Use only lawful, platform-compliant marketing services and content promotion; do not use fake engagement, spam, or services that violate a platform's terms.

## Local run
```bash
cp .env.example .env
# Edit .env and set secure credentials + provider API details
npm install
npm start
```
Open http://localhost:3000
