-- Depends on backend/migrations/20261130000000_create_visits.sql.
-- Additive only: preserves existing visit rows and uses NULL attribution for history
-- collected before device enrollment. Do not apply until approved.

CREATE TABLE IF NOT EXISTS public.employees (
    employee_id uuid PRIMARY KEY,
    employee_code text NOT NULL UNIQUE,
    display_name text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.devices (
    device_id uuid PRIMARY KEY,
    token_hash text NOT NULL UNIQUE,
    employee_id uuid NOT NULL REFERENCES public.employees(employee_id) ON DELETE RESTRICT,
    device_name text NOT NULL,
    browser text NOT NULL CHECK (browser IN ('Chromium', 'Firefox')),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz,
    revoked_at timestamptz
);

ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.visits
    ADD COLUMN IF NOT EXISTS device_id uuid REFERENCES public.devices(device_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS employee_id uuid REFERENCES public.employees(employee_id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS activity_type text NOT NULL DEFAULT 'page'
        CHECK (activity_type IN ('page', 'search')),
    ADD COLUMN IF NOT EXISTS search_engine text,
    ADD COLUMN IF NOT EXISTS search_query text;

CREATE INDEX IF NOT EXISTS visits_device_time_idx
    ON public.visits (device_id, visited_at DESC);
CREATE INDEX IF NOT EXISTS visits_employee_time_idx
    ON public.visits (employee_id, visited_at DESC);
CREATE INDEX IF NOT EXISTS visits_activity_time_idx
    ON public.visits (activity_type, visited_at DESC);

