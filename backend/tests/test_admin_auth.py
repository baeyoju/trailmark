import unittest
from unittest.mock import patch

from werkzeug.security import check_password_hash

import app


class FakeResult:
    def __init__(self, row=None, rows=None):
        self.row = row
        self.rows = rows or []

    def fetchone(self):
        return self.row

    def fetchall(self):
        return self.rows


class FakeDatabase:
    def __init__(self):
        self.credential = None
        self.sessions = {}

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, query, params=()):
        query = " ".join(query.split())
        if query.startswith("SELECT password_hash FROM public.admin_credentials"):
            return FakeResult(
                {"password_hash": self.credential} if self.credential else None
            )
        if query.startswith("SELECT id FROM public.admin_credentials"):
            return FakeResult({"id": 1} if self.credential else None)
        if query.startswith("INSERT INTO public.admin_credentials"):
            if self.credential:
                return FakeResult()
            self.credential = params[0]
            return FakeResult({"id": 1})
        if query.startswith("UPDATE public.admin_credentials"):
            self.credential = params[0]
            return FakeResult()
        if query.startswith("INSERT INTO public.admin_sessions"):
            self.sessions[params[0]] = False
            return FakeResult()
        if query.startswith("SELECT session_hash FROM public.admin_sessions"):
            digest = params[0]
            return FakeResult(
                {"session_hash": digest}
                if digest in self.sessions and not self.sessions[digest]
                else None
            )
        if query.startswith("UPDATE public.admin_sessions"):
            if params:
                self.sessions[params[0]] = True
            else:
                self.sessions = {key: True for key in self.sessions}
            return FakeResult()
        if "FROM public.devices WHERE token_hash" in query:
            return FakeResult()
        if query.startswith("SELECT d.device_id"):
            return FakeResult(rows=[])
        raise AssertionError(f"Unexpected query: {query}")


class AdminAuthTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeDatabase()
        self.patches = [
            patch.object(app, "connect", return_value=self.db),
            patch.object(app, "ADMIN_BOOTSTRAP_TOKEN", "test-bootstrap-token"),
            patch.object(app, "SESSION_COOKIE_SECURE", False),
        ]
        for item in self.patches:
            item.start()
            self.addCleanup(item.stop)
        self.client = app.app.test_client()
        self.origin = {"Origin": "http://localhost"}

    def create_admin(self):
        response = self.client.post(
            "/api/auth/setup",
            json={
                "bootstrap_token": "test-bootstrap-token",
                "password": "a-strong-password-123",
            },
            headers=self.origin,
        )
        self.assertEqual(response.status_code, 201)
        self.assertTrue(check_password_hash(self.db.credential, "a-strong-password-123"))
        self.assertIn("HttpOnly", response.headers["Set-Cookie"])
        self.assertIn("Path=/api", response.headers["Set-Cookie"])
        return response

    def test_setup_creates_hashed_password_and_session(self):
        status = self.client.get("/api/auth/session")
        self.assertEqual(status.json, {"authenticated": False, "setup_required": True})

        response = self.create_admin()
        self.assertIn("trailmark_admin_session", response.headers["Set-Cookie"])
        self.assertEqual(len(self.db.sessions), 1)

        protected = self.client.get("/api/devices")
        self.assertEqual(protected.status_code, 200)

    def test_logout_revokes_session_and_protected_access(self):
        self.create_admin()

        response = self.client.post("/api/auth/logout", headers=self.origin)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(all(self.db.sessions.values()))
        self.assertEqual(self.client.get("/api/devices").status_code, 401)

    def test_login_rejects_incorrect_password(self):
        self.create_admin()

        response = self.client.post(
            "/api/auth/login",
            json={"password": "incorrect-password"},
            headers=self.origin,
        )
        self.assertEqual(response.status_code, 401)

    def test_password_change_revokes_sessions_and_allows_new_password(self):
        self.create_admin()

        response = self.client.post(
            "/api/auth/change-password",
            json={
                "current_password": "a-strong-password-123",
                "new_password": "another-strong-password-456",
            },
            headers=self.origin,
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(all(self.db.sessions.values()))
        self.assertEqual(self.client.get("/api/devices").status_code, 401)

        login = self.client.post(
            "/api/auth/login",
            json={"password": "another-strong-password-456"},
            headers=self.origin,
        )
        self.assertEqual(login.status_code, 200)
        self.assertEqual(self.client.get("/api/devices").status_code, 200)

    def test_visit_collection_still_requires_device_token_not_admin_session(self):
        response = self.client.post(
            "/api/visits",
            json={
                "url": "https://example.com/",
                "title": "Example",
                "browser": "Google Chrome",
                "transition": "navigate",
            },
        )
        self.assertEqual(response.status_code, 401)
        self.assertIn("device token", response.json["error"])

    def test_production_admin_write_rejects_localhost_origin(self):
        with patch.object(app, "TRAILMARK_ENV", "production"), patch.object(
            app, "ADMIN_ALLOWED_ORIGINS", set()
        ):
            response = self.client.post(
                "/api/auth/login",
                json={"password": "irrelevant"},
                headers={
                    "Host": "trailmark.example.org",
                    "Origin": "http://localhost:5173",
                },
            )
        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
