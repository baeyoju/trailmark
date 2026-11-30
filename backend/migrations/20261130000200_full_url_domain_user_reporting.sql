-- Depends on 20261130000000_create_visits.sql and
-- 20261130000100_device_identity_search_analytics.sql.
-- Additive only. Complete URL values are preserved; host columns are backfilled
-- from them, with the legacy domain corrected when a valid hostname is available.

ALTER TABLE public.devices
    ADD COLUMN IF NOT EXISTS windows_username text;

ALTER TABLE public.visits
    ADD COLUMN IF NOT EXISTS domain_host text,
    ADD COLUMN IF NOT EXISTS windows_username text;

-- Recover a hostname from older full URLs when possible. Fall back to the
-- existing domain value for older or nonstandard URLs that cannot be parsed.
UPDATE public.visits
SET domain_host = lower(
    rtrim(
        regexp_replace(
            regexp_replace(
                regexp_replace(substring(url from '://([^/?#]+)'), '^.*@', ''),
                ':\d+$', ''
            ),
            '^\[|\]$', '', 'g'
        ),
        '.'
    )
)
WHERE domain_host IS NULL
  AND url ~* '^https?://[^/?#]+';

UPDATE public.visits
SET domain_host = lower(rtrim(domain, '.'))
WHERE domain_host IS NULL AND domain IS NOT NULL;

-- Backfill the existing domain field from the preserved full URL for legacy
-- rows. These rows predate Windows account attribution, so they remain host-only.
UPDATE public.visits
SET domain = domain_host
WHERE windows_username IS NULL AND domain_host IS NOT NULL;

CREATE INDEX IF NOT EXISTS visits_domain_host_time_idx
    ON public.visits (domain_host, visited_at DESC);

COMMENT ON COLUMN public.visits.url IS
    'Complete HTTP(S) URL reported by the browser, including path, query, and fragment when available.';
COMMENT ON COLUMN public.visits.domain IS
    'For newly collected rows, normalized hostname plus the IT-provisioned Windows username separated by a backslash; legacy rows may contain hostname only.';
COMMENT ON COLUMN public.visits.domain_host IS
    'Normalized hostname only, used for domain analytics and filtering.';

