# Trailmark

Trailmark is a centralized browsing activity collector. Only authorized administrators use the dashboard. Employees do not create accounts, log in, or manually submit records. An administrator registers an employee and browser device; IT deploys the extension and its unique device token; the extension sends permitted navigation events to Flask; Flask validates the device token and writes to Neon PostgreSQL.

## Current database status

The existing Neon `main` branch has the initial `public.visits` table and the first three migrations were applied and live-verified on 2026-11-30. Migrations [`backend/migrations/20261130000300_optional_device_employee_assignment.sql`](backend/migrations/20261130000300_optional_device_employee_assignment.sql), [`backend/migrations/20261130000400_edge_chrome_browser_values.sql`](backend/migrations/20261130000400_edge_chrome_browser_values.sql), and [`backend/migrations/20261130000500_collector_reported_browser.sql`](backend/migrations/20261130000500_collector_reported_browser.sql) are prepared but have **not** been applied. Apply approved migrations in timestamp order. Migration 002 adds a host-only analytics column and Windows-account attribution, backfills hostnames from existing URLs where possible, and leaves complete URLs untouched. Migration 004 allows explicit Google Chrome and Microsoft Edge values; migration 005 lets a new device remain browser-unknown until the collector reports its first visit.

Use the existing Neon project and `main` branch. Put the existing pooled connection URL in `backend/.env` as `DATABASE_URL` for Flask's ordinary request traffic. Keep it server-side. Use an unpooled URL for schema migration/admin SQL. Never put either URL in frontend or extension files.

## Admin and device security

Administrator access uses one shared administrator password and server-managed sessions; the former `ADMIN_API_KEY` is no longer used. Before first use, apply [`backend/migrations/20261202000000_admin_auth_sessions.sql`](backend/migrations/20261202000000_admin_auth_sessions.sql) to Neon using the unpooled connection URL. The first administrator sets a 12–256 character password using the server-side `ADMIN_BOOTSTRAP_TOKEN`; after setup, that token cannot be used to replace the password. Rotate or remove the bootstrap token after initial setup. Passwords are stored as hashes, and the browser receives only a short-lived HttpOnly session cookie. Password changes revoke every active session; logout revokes the current session. Device tokens remain separate and continue to authenticate only browser collection.

### First-time administrator setup

Trailmark has one shared administrator account; there are no admin usernames or individual admin accounts. Employee records are not login accounts.

1. Generate a one-time bootstrap token locally. In PowerShell, run:

   ```powershell
   py -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

2. Set the generated value as `ADMIN_BOOTSTRAP_TOKEN` in `backend/.env` for local use. For Render, the included `render.yaml` generates this value; find it in the service's environment settings. Do not use `ADMIN_API_KEY`.
3. Before first use, apply the admin-auth migration to Neon with the **unpooled** connection URL. Apply approved migrations manually in timestamp order; Flask and deployment do not run migrations automatically.
4. Start the backend and Vite frontend locally, or deploy the Render service after configuring its pooled `DATABASE_URL`. Open `/admin`.
5. On the first visit, enter the bootstrap token and choose an administrator password between 12 and 256 characters. This creates the shared admin credential and signs you in. For subsequent visits, sign in with that password.
6. After setup succeeds, remove or rotate `ADMIN_BOOTSTRAP_TOKEN` from the server environment and restart/redeploy. Password changes are available in the dashboard and revoke all active sessions; log out when finished.

For a separately hosted dashboard, set `ADMIN_ALLOWED_ORIGINS` to its exact HTTPS origin. Production same-origin deployment does not require this setting. Admin writes also validate the request `Origin`; CORS is not authentication.

The dashboard supports employee registration/deactivation/deletion, device registration and employee assignment, token rotation/revocation/deletion, activity views, date/employee/device/activity filters, domain analytics, search reports, and clearing activity. Employee records are not login accounts. Device registration returns a cryptographically random long-lived device token once. Flask stores only its SHA-256 hash and associates it with exactly one device and employee. A device sends only its own token in `X-Device-Token`; revocation or rotation invalidates the previous token immediately. Do not reuse tokens across devices.

Deleting an employee permanently deletes that employee, all devices currently assigned to them, and visits associated with that employee or those devices. Deleting a device permanently deletes its recorded visits. Both actions require dashboard confirmation and cannot be undone. Deactivating an employee preserves their history.

For production, deploy the single-origin service to Render using the included [`Dockerfile`](Dockerfile) and [`render.yaml`](render.yaml). Render terminates HTTPS; the service serves the public landing page at `/`, the existing admin dashboard at `/admin`, API routes under `/api/*`, and the extension ZIP under `/downloads/*`. Set `DATABASE_URL` in Render to the existing pooled Neon URL. The deployment template generates an `ADMIN_BOOTSTRAP_TOKEN`, available in the service's Render environment settings. Apply the auth migration manually with the unpooled Neon URL before first use, then copy the bootstrap token and visit `/admin` to set the password. Rotate or remove the token after setup; do not apply migrations automatically during deploy. For managed devices, set the extension policy's `apiUrl` to the Render HTTPS origin. The API's process-local rate limits are a basic guard and are not a substitute for shared rate limiting in a multi-worker or public deployment.

## Browser extension and IT deployment

The Chromium Manifest V3 collector in `extension/` supports both Google Chrome and Microsoft Edge. Install that same managed extension package in either browser. It detects the running browser and includes it with each visit; administrators do not select a browser during device enrollment. The browser is stored on each activity record and shown in the dashboard, while the device list shows the latest browser reported by that device. It observes top-level committed HTTP(S) navigation, same-document history URL changes, and reference-fragment changes. Firefox is not a supported deployment target. The complete browser URL is retained as supplied, including paths, query parameters, and fragments when available. URLs can contain search terms, session identifiers, or other sensitive values even when dedicated search-term extraction is off. Treat full URLs as sensitive data and restrict history/report access to authorized administrators. The collector does not observe subframes, form fields, passwords, keystrokes, or page contents. Browser-internal URLs are excluded. Search activity is classified separately; dedicated search-query storage defaults to off.

Configure `excludedDomains` in each extension's managed browser policy for exclusions that should be stopped before data is sent. Entries match the named host and its subdomains. `COLLECTION_EXCLUDED_DOMAINS` in Flask provides a server-side backstop; it prevents storage but cannot prevent transmission to Flask, so keep the two settings aligned. The example domains in `backend/.env.example` are placeholders. Full URLs are never reduced to domain-only records.

For each browser profile, register its assigned Windows account with the device in the dashboard. The browser extension cannot independently read the Windows login name; IT must provision the correct account for the managed profile. New visit rows store the normalized host in `domain_host`, and `domain` as `hostname\windows_username`. Domain analytics group by `domain_host`, not the composite value. Historical visits can recover a host from `url`, but their original Windows account is unavailable and remains null. Treat account names and complete URLs as sensitive employee data.

IT should install the browser extension through the organization's browser management system and populate managed settings per browser profile:

- `deviceToken`: the unique long-lived token returned when the device is registered in the dashboard.
- `apiUrl`: the organization's HTTPS Flask API base URL (for example `https://trailmark.example.org`).
- `collectionEnabled`: `true` to collect, `false` to pause.
- `captureSearchTerms`: `false` by default; enable only under the disclosed policy.
- `excludedDomains`: hostnames excluded before event submission, such as internal or sensitive sites.

Chrome and Edge validate these settings against `extension/managed_schema.json`. A profile with missing/invalid device settings submits nothing. Managed settings take precedence over the local administrator-testing options. Employees do not need to open the options page. For development only, an administrator can load the unpacked extension and use its options page to configure a test token and API URL; do not ask employees to do this.

The extension has an HTTPS host permission because the IT-managed API hostname is deployment-specific. Its background worker sends event data only to the configured `apiUrl`; it does not inject scripts into visited pages or read page content. Scope the deployment and API hostname to the organization's controlled service.

## Data retention

`VISIT_RETENTION_DAYS=0` (the default in `backend/.env.example`) disables automatic deletion. Set a positive integer to delete visits older than that many days when an authenticated device submits an event. Retention is applied to `public.visits`; employee and device registry records remain for attribution and audit. Define and disclose the organization's retention period before enabling collection. Admins can also clear all visit history from the dashboard.

## Run locally

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Set DATABASE_URL, ADMIN_BOOTSTRAP_TOKEN, exclusions, and the organization's retention policy in .env.
py app.py
```

Run the dashboard in another terminal:

```powershell
cd frontend
npm install
npm run dev
```

The Vite frontend serves the public landing page at `http://127.0.0.1:5173/` and the existing admin dashboard at `http://127.0.0.1:5173/admin`. In development, Vite forwards `/api/*` requests to Flask at `127.0.0.1:5000`. On first visit to `/admin`, use the configured one-time bootstrap token to set the administrator password.

The production Docker image builds the frontend and serves it from Flask/Gunicorn on the same origin as the API. Configure Render's `DATABASE_URL` with the pooled Neon connection string, then deploy. Render supplies HTTPS; keep `TRAILMARK_ENV=production`, `SESSION_COOKIE_SECURE=true`, and `TRAILMARK_TRUST_PROXY_HOPS=1` as set in `render.yaml`.

## Test collector access from other LAN computers

The admin dashboard remains local in this setup; only the collector API is made reachable to LAN devices. Use an organization-approved certificate whose subject alternative name matches the hostname (or IP address) clients will use, and install its issuing CA as trusted on each test computer. A self-signed certificate that clients do not trust will cause extension requests to fail.

Set the following in `backend/.env` and start Flask. Change the sample `TRAILMARK_HOST=127.0.0.1` to `0.0.0.0`:

```text
TRAILMARK_HOST=0.0.0.0
TRAILMARK_PORT=5000
TRAILMARK_TLS_CERT=C:\path\to\lan-certificate.pem
TRAILMARK_TLS_KEY=C:\path\to\lan-private-key.pem
```

Allow inbound TCP port 5000 only on the trusted private LAN profile, and limit access to the intended subnet. Do not create a public/internet-facing firewall rule. From another LAN computer, verify `https://<lan-hostname>:5000/api/health` returns `{"status":"ok"}`. Use that same HTTPS origin as the extension policy's `apiUrl` (for example `https://trailmark-pc.example.org:5000`) and provision each browser profile with its own device token. Do not use `0.0.0.0` as the client URL; it is only the server bind address.

The HTTPS certificate must cover the exact hostname or IP in `apiUrl`, and clients must trust its issuer. The dashboard is not served to LAN devices by this local testing configuration. For production, use the Render deployment described above; do not expose Flask's built-in development server.

The local admin dashboard must also use the LAN API address so it can enroll devices and view their activity. Set `VITE_API_URL=https://<lan-hostname>:5000/api` in `frontend/.env.local`, then run/restart Vite. Keep the dashboard on the administrator's computer; it will call the shared API over HTTPS. The admin computer must trust the same certificate authority.

## API routes

- `GET /api/health` — service health.
- `GET /api/auth/session`, `POST /api/auth/setup`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/change-password` — administrator session management.
- `POST /api/visits` — device-authenticated visit ingestion.
- `GET /api/visits`, `GET /api/summary` — admin activity and summary.
- `GET /api/analytics/domains`, `GET /api/analytics/searches` — admin reports.
- `GET/POST /api/employees`, `PATCH/DELETE /api/employees/<id>` — employee registry and permanent deletion of associated devices/visits.
- `GET/POST /api/devices`, `PATCH/DELETE /api/devices/<id>`, `POST /api/devices/<id>/rotate-token` — device assignment, credentials, and permanent deletion of its visits.
- `DELETE /api/visits` — clear visit rows (admin only).

The historical Supabase migration remains for reference. Do not execute it against Neon; it includes Supabase-specific role grants and RLS statements.
