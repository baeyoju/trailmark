# TRAILMARK Development Log

## 2026-11-30

### Implementation snapshot at that date

- Flask remains the server-side API and uses psycopg with `DATABASE_URL`; administrator authentication and per-device token authentication are separate.
- The Chromium Manifest V3 extension in `extension/` is the supported collector for both Google Chrome and Microsoft Edge. It submits permitted top-level navigation and same-document history events and keeps the full HTTP/HTTPS URL, including paths, query strings, and fragments. Firefox is not a supported deployment target.
- The backend validates URLs and derives the normalized hostname itself. Reporting can group by hostname while retaining the complete URL for browsing history.
- Domain exclusions are configurable for managed extension deployments and on the backend. Dedicated search-query extraction is configurable and disabled by default. Full URLs can still contain search terms or other sensitive query values.
- Employee Windows account attribution is provisioned by IT/admin during device registration; the extension does not independently discover the logged-in Windows account.
- The admin dashboard provides activity browsing, host/domain analytics, date and employee/device filters, and employee/device management.
- At this snapshot, the dashboard retained the then-current admin API key in browser local storage; that authentication flow was replaced on 2026-12-02.
- The dashboard polls its Flask endpoints every 15 seconds while the tab is visible, with manual refresh still available.
- The admin login and all existing dashboard views use the TRAILMARK black, yellow, white, and neutral glassmorphism design system; the layout remains responsive and uses Aptos Display with system fallbacks.
- Browsing history and search analytics show locally rendered circular site/search-engine marks. They use recorded hostnames and search-engine classifications without requesting third-party favicon services.

### Database and migrations

- Device enrollment now offers Google Chrome and Microsoft Edge. Migration `20261130000400_edge_chrome_browser_values.sql` is prepared to allow those stored browser names while preserving legacy rows; it has not been applied. Existing Neon constraints must be updated before the new browser values can be saved successfully.

Migration order:

1. `backend/migrations/20261130000000_create_visits.sql` — applied and live verified on Neon `main`.
2. `backend/migrations/20261130000100_device_identity_search_analytics.sql` — applied and live verified on Neon `main`.
3. `backend/migrations/20261130000200_full_url_domain_user_reporting.sql` — applied and live verified on Neon `main`; includes hostname/Windows-account reporting fields while preserving full URLs and existing rows.

No migrations were executed during verification. The repository does not currently run migrations automatically; its ordered migration ledger records the verified live status.

### Verification status

- Live Neon `main` verified: only the expected `public.visits`, `public.employees`, and `public.devices` tables; expected columns, constraints, foreign keys, and indexes; identity generation for `visits.id`; RLS enabled on all three tables, with no policies. The Flask role is `neondb_owner`, which has `BYPASSRLS`.
- Live Flask workflow passed with Python 3.11.9 and pinned psycopg 3.2.9: admin authentication, employee/device registration and assignment, token hashing/authentication/revocation/rotation, visit insertion/retrieval, URL/domain/account attribution, search classification, exclusions, and reporting filters. Temporary verification rows were removed.
- Fixed the `/api/devices` query to group selected employee columns correctly; the dashboard device-list endpoint then passed against live Neon.
- Chromium and Firefox collector behavior passed Node VM simulations for navigation/history/fragment events, managed settings, exclusions, payloads, and API errors. JavaScript syntax and managed configuration JSON checks passed.
- Frontend production build and Python compilation passed. At that date, no checked-in backend test suite or browser automation suite existed; a real browser install/load test was not run.
- Restored a working Python 3.11.9 environment using the existing pinned requirements at `backend/.venv-restored`. The repository tracks `backend/.venv`, so that directory was returned to its tracked state to avoid recording generated dependency changes; the restored environment is kept separately and local runtime/cache directories are ignored by Git.

No credentials or connection strings belong in this log.

## 2026-12-02

### Administrator authentication and deployment

- Replaced the former `ADMIN_API_KEY` authentication with one shared administrator password and a one-time `ADMIN_BOOTSTRAP_TOKEN` setup flow. There are no separate employee or administrator usernames.
- Password hashes and SHA-256 hashes of opaque session tokens are stored in Neon. Administrators receive an HttpOnly session cookie; logout revokes its session, and password changes revoke all active sessions.
- Added admin login, logout, and password-change endpoints and origin validation for admin writes. The backend no longer reads `ADMIN_API_KEY`.
- Added `backend/migrations/20261202000000_admin_auth_sessions.sql`. It is prepared but has not been applied to Neon.
- Added the Render single-origin Docker deployment. It serves the landing page at `/`, the dashboard at `/admin`, API routes under `/api/`, and the extension ZIP under `/downloads/`. The Docker frontend build copies `landing_page/styles.css` into the location expected by the existing `LandingPage.jsx` import.
- Browser visit collection and its `X-Device-Token` authentication were not changed.
- The README now documents first-time shared administrator setup: configure `ADMIN_BOOTSTRAP_TOKEN`, apply migrations manually with the unpooled Neon URL, open `/admin`, set a 12–256 character password, and remove or rotate the bootstrap token after setup.

### Verification

- Frontend `npm run build` passed.
- Backend compilation and six focused admin-auth tests passed, including password setup/hash, login failure, logout and password-change revocation, origin validation, and the device-token collection boundary.
- Flask route smoke checks passed for `/`, `/admin`, `/api/health`, and `/downloads/trailmark-chromium.zip`.
- `docker build -t trailmark .` passed, including the Vite production build inside the image.
- No migration was applied and no Render deployment was performed during this work.
