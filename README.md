# SYM BOOST

A dark, responsive personal SMM dashboard with a server-side connector for a standard SMM API v2-compatible provider.

## Included
- Login-protected dashboard
- Provider service catalogue
- Submit orders and refresh order status
- Order history stored in SQLite
- Provider API key stays on the server
- Responsive dark interface

## Deploy on Render
1. Open Render and choose **New → Web Service**.
2. Connect the GitHub repository `S4Y3M/SYM-BOOST`.
3. Runtime: **Node**; Build command: `npm install`; Start command: `npm start`.
4. Add environment variables listed below before the first deploy.
5. For persistent order history, attach a persistent disk and set `DB_PATH=/var/data/symboost.sqlite` (mount the disk at `/var/data`). Without persistent storage, local SQLite data can be lost on redeploy/restart.

## Required environment variables
- `SESSION_SECRET`: long random secret
- `ADMIN_USERNAME`: your private login username
- `ADMIN_PASSWORD`: strong unique password; set before the first deploy
- `SMM_API_URL`: provider's API endpoint (must support standard SMM API v2 actions)
- `SMM_API_KEY`: provider API key

Optional: `PORT` is supplied by Render. `DB_PATH` selects the SQLite database path.

**Never commit `.env`, put API keys in frontend files, or share provider credentials in chat.** The initial admin account is created on first start. Set the credentials before the first deployment; changing environment variables later does not automatically change an already-created account's password.

## Provider compatibility
The backend calls the common API v2 actions: `services`, `add`, `status`, and `balance`. Confirm your provider's API documentation and endpoint before configuring it.

## Local run
```bash
cp .env.example .env
# Edit .env with private credentials
npm install
npm start
```
Open http://localhost:3000

## Not enabled yet
Add-funds and payment processing are intentionally disabled until a real payment gateway and verified server-side webhooks are integrated. Use only lawful, platform-compliant promotion services; fake engagement and spam can violate platform rules.
