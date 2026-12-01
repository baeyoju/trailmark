-- Depends on backend/migrations/20261130000400_edge_chrome_browser_values.sql.
-- Device browser is unknown until the collector reports a visit; visits retain
-- the browser reported for that specific event.
ALTER TABLE public.devices
    ALTER COLUMN browser DROP NOT NULL;
