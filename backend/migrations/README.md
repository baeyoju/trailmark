# Migration order and status

Apply approved SQL files in timestamp order. The migration SQL is not auto-run by Flask. Update this ledger only after a successful application to the named Neon branch; do not mark a file applied based on local syntax checks.

| Migration | Dependency | Neon `main` status |
| --- | --- | --- |
| `20261130000000_create_visits.sql` | None | Applied; live verified 2026-11-30 |
| `20261130000100_device_identity_search_analytics.sql` | `20261130000000` | Applied; live verified 2026-11-30 |
| `20261130000200_full_url_domain_user_reporting.sql` | `20261130000000`, `20261130000100` | Applied; live verified 2026-11-30 |
| `20261130000300_optional_device_employee_assignment.sql` | `20261130000100` | Prepared; not applied |
| `20261130000400_edge_chrome_browser_values.sql` | `20261130000100` | Prepared; not applied |
| `20261130000500_collector_reported_browser.sql` | `20261130000400` | Prepared; not applied |
| `20261202000000_admin_auth_sessions.sql` | None | Prepared; not applied |

There is no automated migration runner or database-side migration ledger in the repository. The existing migration statuses above were verified from the live Neon `main` catalog on 2026-11-30; the admin-auth migration is prepared but has not been applied. No migrations were run during this work. Preserve this ordered ledger alongside any operational change record for Neon `main`.
