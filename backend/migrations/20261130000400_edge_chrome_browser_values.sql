-- Depends on backend/migrations/20261130000100_device_identity_search_analytics.sql.
-- Adds Edge and Google Chrome as explicit device browser values. Legacy values
-- remain valid so existing device records are preserved. New API registrations
-- accept only Edge and Google Chrome. Do not apply until approved.
ALTER TABLE public.devices
    DROP CONSTRAINT IF EXISTS devices_browser_check;

ALTER TABLE public.devices
    ADD CONSTRAINT devices_browser_check
    CHECK (browser IN ('Chromium', 'Firefox', 'Google Chrome', 'Microsoft Edge'));
