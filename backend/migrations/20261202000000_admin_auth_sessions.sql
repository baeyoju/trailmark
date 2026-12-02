CREATE TABLE public.admin_credentials (
    id smallint PRIMARY KEY CHECK (id = 1),
    password_hash text NOT NULL,
    password_changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.admin_sessions (
    session_hash char(64) PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CONSTRAINT admin_sessions_expiry_after_creation
        CHECK (expires_at > created_at)
);

CREATE INDEX admin_sessions_expires_at_idx
    ON public.admin_sessions (expires_at);

ALTER TABLE public.admin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
