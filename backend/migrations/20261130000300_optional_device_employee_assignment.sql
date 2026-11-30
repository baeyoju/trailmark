-- Depends on backend/migrations/20261130000100_device_identity_search_analytics.sql.
-- Allows devices to be enrolled before an employee is assigned. Existing rows and
-- employee assignments are preserved. Do not apply until approved.
ALTER TABLE public.devices
    ALTER COLUMN employee_id DROP NOT NULL;
