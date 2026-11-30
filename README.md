# Trailmark

Trailmark is a centralized browsing activity collector. Only authorized administrators use the dashboard. Employees do not create accounts, log in, or manually submit records. An administrator registers an employee and browser device; IT deploys the extension and its unique device credential; the extension sends permitted navigation events to Flask; Flask validates the device token and writes to Neon PostgreSQL.

## Current database status

The existing Neon `main` branch has the initial `public.visits` table and the first three migrations were applied and live-verified on 2026-11-30. Migration [`backend/migrations/20261130000300_optional_device_employee_assignment.sql`](backend/migrations/20261130000300_optional_device_employee_assignment.sql) and [`backend/migrations/20261130000400_edge_chrome_browser_values.sql`](backend/migrations/20261130000400_edge_chrome_browser_values.sql) are prepared but have **not** been applied. Apply approved migrations in timestamp order. Migration 002 adds a host-only analytics column and Windows-account attribution, backfills hostnames from existing URLs where possible, and leaves complete URLs untouched. Migration 004 adds explicit Google Chrome and Microsoft Edge browser values while preserving legacy device records.

Use the existing Neon project and `main` branch. Put the existing pooled connection URL in `backend/.env` as `DATABASE_URL` for Flask's ordinary request traffic. Keep it server-side. Use an unpooled URL for schema migration/admin SQL. Never put either URL in frontend or extension files.

## Admin and device security

Set `ADMIN_API_KEY` in `backend/.env` to a long random secret. Only the admin dashboard sends it as `X-Admin-Key`; the key is entered at runtime and held in the tab's memory, not built into frontend assets. This is a shared administrator API credential, so distribute it only to authorized administrators and rotate it if exposed. It is not a device credential.

For a separately hosted dashboard, set `ADMIN_ALLOWED_ORIGINS` to its exact HTTPS origin (the example value in `.env.example` is a placeholder). CORS is a browser control, not authentication; every admin API route still checks the admin key.

The dashboard supports employee registration/deactivation, device registration and employee assignment, token rotation/revocation, activity views, date/employee/device/activity filters, domain analytics, search reports, and clearing activity. Employee records are not login accounts. Device registration returns a cryptographically random token once. Flask stores its SHA-256 hash and associates it with exactly one device and employee. A device sends only its own token in `X-Device-Token`; revocation or rotation invalidates the previous token immediately. Do not reuse tokens across devices.

For production, deploy Flask behind HTTPS on an organization-managed, reachable API hostname, and set `apiUrl` in the extension's managed policy. The development default is `http://127.0.0.1:5000`. The server currently binds to loopback; change the deployment binding only as part of a secured server deployment. Admin dashboard access also needs to be restricted to authorized administrators at the network and identity layers. The API's process-local rate limits are a basic guard and are not a substitute for shared rate limiting in a multi-worker or public deployment.

## Browser extension and IT deployment

The Chromium Manifest V3 collector in `extension/` supports both Google Chrome and Microsoft Edge. Install that same managed extension package in either browser. It observes top-level committed HTTP(S) navigation, same-document history URL changes, and reference-fragment changes. Firefox is not a supported deployment target. The complete browser URL is retained as supplied, including paths, query parameters, and fragments when available. URLs can contain search terms, session identifiers, or other sensitive values even when dedicated search-term extraction is off. Treat full URLs as sensitive data and restrict history/report access to authorized administrators. The collector does not observe subframes, form fields, passwords, keystrokes, or page contents. Browser-internal URLs are excluded. Search activity is classified separately; dedicated search-query storage defaults to off.

Configure `excludedDomains` in each extension's managed browser policy for exclusions that should be stopped before data is sent. Entries match the named host and its subdomains. `COLLECTION_EXCLUDED_DOMAINS` in Flask provides a server-side backstop; it prevents storage but cannot prevent transmission to Flask, so keep the two settings aligned. The example domains in `backend/.env.example` are placeholders. Full URLs are never reduced to domain-only records.

For each browser profile, register its assigned Windows account with the device in the dashboard. The browser extension cannot independently read the Windows login name; IT must provision the correct account for the managed profile. New visit rows store the normalized host in `domain_host`, and `domain` as `hostname\windows_username`. Domain analytics group by `domain_host`, not the composite value. Historical visits can recover a host from `url`, but their original Windows account is unavailable and remains null. Treat account names and complete URLs as sensitive employee data.

IT should install the browser extension through the organization's browser management system and populate managed settings per browser profile:

- `deviceToken`: the unique one-time token for that registered device.
- `apiUrl`: the organization's HTTPS Flask API base URL (for example `https://trailmark.example.org`).
- `collectionEnabled`: `true` to collect, `false` to pause.
- `captureSearchTerms`: `false` by default; enable only under the disclosed policy.
- `excludedDomains`: hostnames excluded before event submission, such as internal or sensitive sites.

Chrome and Edge validate these settings against `extension/managed_schema.json`. A profile with missing/invalid device settings submits nothing. Managed settings take precedence over the local administrator-testing options. Employees do not need to open the options page. For development only, an administrator can load the unpacked extension and use its options page; do not ask employees to do this.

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
# Set DATABASE_URL, ADMIN_API_KEY, exclusions, and the organization's retention policy in .env.
py app.py
```

Run the dashboard in another terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open the Vite URL and enter the configured admin key. The backend listens on `127.0.0.1:5000` for local development.

## API routes

- `GET /api/health` — service health.
- `POST /api/visits` — device-authenticated visit ingestion.
- `GET /api/visits`, `GET /api/summary` — admin activity and summary.
- `GET /api/analytics/domains`, `GET /api/analytics/searches` — admin reports.
- `GET/POST /api/employees`, `PATCH /api/employees/<id>` — employee registry (deactivation instead of hard deletion).
- `GET/POST /api/devices`, `PATCH /api/devices/<id>`, `POST /api/devices/<id>/rotate-token` — device assignment and credentials.
- `DELETE /api/visits` — clear visit rows (admin only).

The historical Supabase migration remains for reference. Do not execute it against Neon; it includes Supabase-specific role grants and RLS statements.
