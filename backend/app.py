from __future__ import annotations

import hashlib
import hmac
import ipaddress
import os
import secrets
import socket
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from functools import wraps
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from uuid import UUID, uuid4

import psycopg
from dotenv import load_dotenv
from flask import Flask, g, jsonify, request, send_from_directory
from psycopg.rows import dict_row
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")
DATABASE_URL = os.environ.get("DATABASE_URL", "")
ADMIN_BOOTSTRAP_TOKEN = os.environ.get("ADMIN_BOOTSTRAP_TOKEN", "")
ADMIN_ALLOWED_ORIGINS = {
    value.strip().rstrip("/")
    for value in os.environ.get("ADMIN_ALLOWED_ORIGINS", "").split(",")
    if value.strip()
}
LOCAL_ADMIN_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173"}
ADMIN_SESSION_COOKIE = "trailmark_admin_session"
TRAILMARK_ENV = os.environ.get("TRAILMARK_ENV", "development").strip().lower()


def environment_flag(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    normalized = value.strip().lower()
    if normalized in ("1", "true", "yes", "on"):
        return True
    if normalized in ("0", "false", "no", "off"):
        return False
    raise RuntimeError(f"{name} must be a boolean value.")


SESSION_COOKIE_SECURE = environment_flag(
    "SESSION_COOKIE_SECURE", TRAILMARK_ENV == "production"
)

try:
    ADMIN_SESSION_TTL_HOURS = int(os.environ.get("ADMIN_SESSION_TTL_HOURS", "12"))
    TRUSTED_PROXY_HOPS = int(os.environ.get("TRAILMARK_TRUST_PROXY_HOPS", "0"))
except ValueError as error:
    raise RuntimeError("Admin session and trusted proxy settings must be integers.") from error
if not 1 <= ADMIN_SESSION_TTL_HOURS <= 24:
    raise RuntimeError("ADMIN_SESSION_TTL_HOURS must be between 1 and 24.")
if not 0 <= TRUSTED_PROXY_HOPS <= 5:
    raise RuntimeError("TRAILMARK_TRUST_PROXY_HOPS must be between 0 and 5.")

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024
if TRUSTED_PROXY_HOPS:
    app.wsgi_app = ProxyFix(
        app.wsgi_app,
        x_for=TRUSTED_PROXY_HOPS,
        x_proto=TRUSTED_PROXY_HOPS,
        x_host=TRUSTED_PROXY_HOPS,
    )
FRONTEND_DIST = ROOT.parent / "frontend" / "dist"
try:
    VISIT_RETENTION_DAYS = max(0, int(os.environ.get("VISIT_RETENTION_DAYS", "0")))
except ValueError:
    VISIT_RETENTION_DAYS = 0
COLLECTION_EXCLUDED_DOMAINS = tuple(
    value.strip().lower().strip(".")
    for value in os.environ.get("COLLECTION_EXCLUDED_DOMAINS", "").split(",")
    if value.strip()
)


def connect() -> psycopg.Connection:
    if not DATABASE_URL:
        raise RuntimeError("Set DATABASE_URL in backend/.env to your Neon PostgreSQL connection string.")
    return psycopg.connect(DATABASE_URL, row_factory=dict_row)


class WindowLimiter:
    """Small process-local sliding window limiter for this local Flask service."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._calls = 0

    def allow(self, key: str, limit: int, window: int = 60) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window
        with self._lock:
            self._calls += 1
            if self._calls % 256 == 0:
                for old_key in list(self._hits):
                    old_hits = self._hits[old_key]
                    while old_hits and old_hits[0] <= cutoff:
                        old_hits.popleft()
                    if not old_hits:
                        self._hits.pop(old_key, None)
            hits = self._hits[key]
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= limit:
                return False, max(1, int(window - (now - hits[0])))
            hits.append(now)
            return True, 0


limiter = WindowLimiter()


def limited(limit: int, key_func=None, window: int = 60):
    def decorate(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            key = key_func() if key_func else (request.remote_addr or "unknown")
            allowed, retry_after = limiter.allow(f"{view.__name__}:{key}", limit, window)
            if not allowed:
                response = jsonify(error="Rate limit exceeded. Try again shortly.")
                response.status_code = 429
                response.headers["Retry-After"] = str(retry_after)
                return response
            return view(*args, **kwargs)

        return wrapped
    return decorate


def admin_origin_allowed(origin: str | None) -> bool:
    if not origin:
        return False
    normalized = origin.rstrip("/")
    return (
        normalized == request.host_url.rstrip("/")
        or normalized in ADMIN_ALLOWED_ORIGINS
        or (TRAILMARK_ENV != "production" and normalized in LOCAL_ADMIN_ORIGINS)
    )


def session_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_admin_session(db) -> str:
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=ADMIN_SESSION_TTL_HOURS)
    db.execute(
        "INSERT INTO public.admin_sessions (session_hash, expires_at) VALUES (%s, %s)",
        (session_hash(token), expires_at),
    )
    return token


def set_admin_session_cookie(response, token: str):
    response.set_cookie(
        ADMIN_SESSION_COOKIE,
        token,
        max_age=ADMIN_SESSION_TTL_HOURS * 60 * 60,
        secure=SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="Lax",
        path="/api",
    )
    return response


def clear_admin_session_cookie(response):
    response.delete_cookie(
        ADMIN_SESSION_COOKIE,
        secure=SESSION_COOKIE_SECURE,
        httponly=True,
        samesite="Lax",
        path="/api",
    )
    return response


def admin_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if request.method in {"POST", "PATCH", "PUT", "DELETE"}:
            if not admin_origin_allowed(request.headers.get("Origin")):
                return jsonify(error="Request origin is not allowed."), 403
        token = request.cookies.get(ADMIN_SESSION_COOKIE, "")
        if not token or len(token) > 256:
            return jsonify(error="Unauthorized. Sign in to continue."), 401
        with connect() as db:
            session = db.execute(
                """SELECT session_hash FROM public.admin_sessions
                   WHERE session_hash = %s AND revoked_at IS NULL AND expires_at > now()""",
                (session_hash(token),),
            ).fetchone()
        if session is None:
            return jsonify(error="Unauthorized. Sign in to continue."), 401
        g.admin_session_hash = session["session_hash"]
        return view(*args, **kwargs)
    return wrapped


def admin_limit(view):
    return limited(300)(admin_required(view))


def json_object():
    if not request.is_json:
        return None
    value = request.get_json(silent=True)
    return value if isinstance(value, dict) else None


def clean_text(value, label: str, max_length: int, *, required: bool = False):
    if value is None:
        value = ""
    if not isinstance(value, str):
        return None, f"{label} must be text."
    value = value.strip()
    if required and not value:
        return None, f"{label} is required."
    if len(value) > max_length:
        return None, f"{label} must be at most {max_length} characters."
    return value or None, None


def clean_windows_username(value):
    username, error = clean_text(value, "windows_username", 256, required=True)
    if error:
        return None, error
    if any(ord(char) < 32 for char in username):
        return None, "windows_username cannot contain control characters."
    return username.casefold(), None


def valid_timestamp(value):
    if value is None:
        return datetime.now(timezone.utc)
    if not isinstance(value, str) or len(value) > 64:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return None
    return parsed.astimezone(timezone.utc)


def normalize_hostname(hostname: str) -> str:
    """Return a stable lowercase host without a terminal dot or port."""
    host = hostname.rstrip(".")
    if host.startswith("[") and host.endswith("]"):
        host = host[1:-1]
    try:
        return ipaddress.ip_address(host).compressed.lower()
    except ValueError:
        return host.encode("idna").decode("ascii").lower()


def host_is_excluded(hostname: str, excluded_domains) -> bool:
    host = hostname.lower().rstrip(".")
    return any(host == item or host.endswith("." + item) for item in excluded_domains if item)


SEARCH_ENGINES = (
    ("google", ("google.",), "/search", "q"),
    ("bing", ("bing.com",), "/search", "q"),
    ("duckduckgo", ("duckduckgo.com",), None, "q"),
    ("yahoo", ("search.yahoo.com",), "/search", "p"),
    ("brave", ("search.brave.com",), "/search", "q"),
    ("ecosia", ("ecosia.org",), "/search", "q"),
    ("yandex", ("yandex.",), None, "text"),
)


def classify_search(url: str, capture_terms: bool) -> tuple[str, str | None, str | None]:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    for engine, hosts, path, parameter in SEARCH_ENGINES:
        if not any(host == suffix or host.endswith("." + suffix) or (suffix.endswith(".") and host.startswith(suffix)) for suffix in hosts):
            continue
        if path and not parsed.path.startswith(path):
            continue
        query = parse_qs(parsed.query).get(parameter, [""])[0].strip()
        if query:
            return "search", engine, (query[:500] if capture_terms else None)
    return "page", None, None


def device_from_request(db):
    token = request.headers.get("X-Device-Token", "")
    if len(token) < 32 or len(token) > 256:
        return None
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    return db.execute(
        """SELECT device_id, employee_id, device_name, browser, windows_username
           FROM public.devices WHERE token_hash = %s AND revoked_at IS NULL""",
        (digest,),
    ).fetchone()


@app.before_request
def authorize_and_cors_preflight():
    if request.method == "OPTIONS":
        return ("", 204)


@app.after_request
def add_cors_headers(response):
    origin = request.headers.get("Origin", "")
    is_admin_origin = admin_origin_allowed(origin)
    if is_admin_origin or origin.startswith(("chrome-extension://", "moz-extension://")):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, X-Device-Token"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
        if is_admin_origin:
            response.headers["Access-Control-Allow-Credentials"] = "true"
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.is_secure and TRAILMARK_ENV == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.get("/")
@app.get("/admin", strict_slashes=False)
def frontend_entry():
    return send_from_directory(FRONTEND_DIST, "index.html")


@app.get("/assets/<path:filename>")
def frontend_asset(filename):
    return send_from_directory(FRONTEND_DIST / "assets", filename)


@app.get("/downloads/<path:filename>")
def frontend_download(filename):
    return send_from_directory(FRONTEND_DIST / "downloads", filename, as_attachment=True)


@app.errorhandler(413)
def request_too_large(_error):
    return jsonify(error="Request body is too large."), 413


def valid_admin_password(password) -> bool:
    return isinstance(password, str) and 12 <= len(password) <= 256


@app.get("/api/auth/session")
def admin_session_status():
    with connect() as db:
        credential = db.execute(
            "SELECT password_hash FROM public.admin_credentials WHERE id = 1"
        ).fetchone()
        if credential is None:
            return jsonify(authenticated=False, setup_required=True)
        token = request.cookies.get(ADMIN_SESSION_COOKIE, "")
        if not token or len(token) > 256:
            return jsonify(authenticated=False, setup_required=False)
        session = db.execute(
            """SELECT session_hash FROM public.admin_sessions
               WHERE session_hash = %s AND revoked_at IS NULL AND expires_at > now()""",
            (session_hash(token),),
        ).fetchone()
    if session is None:
        response = jsonify(authenticated=False, setup_required=False)
        return clear_admin_session_cookie(response)
    return jsonify(authenticated=True, setup_required=False)


@app.post("/api/auth/setup")
@limited(5, window=900)
def setup_admin():
    if not admin_origin_allowed(request.headers.get("Origin")):
        return jsonify(error="Request origin is not allowed."), 403
    data = json_object()
    if data is None:
        return jsonify(error="A JSON object is required."), 400
    bootstrap_token = data.get("bootstrap_token")
    password = data.get("password")
    if not isinstance(bootstrap_token, str) or len(bootstrap_token) > 512:
        return jsonify(error="A valid setup token is required."), 401
    if not ADMIN_BOOTSTRAP_TOKEN or not hmac.compare_digest(bootstrap_token, ADMIN_BOOTSTRAP_TOKEN):
        return jsonify(error="Invalid setup token."), 401
    if not valid_admin_password(password):
        return jsonify(error="Password must be between 12 and 256 characters."), 400
    password_hash = generate_password_hash(password)
    with connect() as db:
        credential = db.execute(
            "SELECT id FROM public.admin_credentials WHERE id = 1"
        ).fetchone()
        if credential is not None:
            return jsonify(error="Administrator setup is already complete."), 409
        created = db.execute(
            """INSERT INTO public.admin_credentials (id, password_hash)
               VALUES (1, %s) ON CONFLICT (id) DO NOTHING RETURNING id""",
            (password_hash,),
        ).fetchone()
        if created is None:
            return jsonify(error="Administrator setup is already complete."), 409
        token = create_admin_session(db)
    response = jsonify(authenticated=True)
    set_admin_session_cookie(response, token)
    return response, 201


@app.post("/api/auth/login")
@limited(5, window=900)
def login_admin():
    if not admin_origin_allowed(request.headers.get("Origin")):
        return jsonify(error="Request origin is not allowed."), 403
    data = json_object()
    if data is None:
        return jsonify(error="A JSON object is required."), 400
    password = data.get("password")
    if not isinstance(password, str) or len(password) > 256:
        return jsonify(error="Invalid administrator password."), 401
    with connect() as db:
        credential = db.execute(
            "SELECT password_hash FROM public.admin_credentials WHERE id = 1"
        ).fetchone()
        if credential is None or not check_password_hash(credential["password_hash"], password):
            return jsonify(error="Invalid administrator password."), 401
        token = create_admin_session(db)
    response = jsonify(authenticated=True)
    set_admin_session_cookie(response, token)
    return response


@app.post("/api/auth/logout")
@limited(30, window=300)
def logout_admin():
    if not admin_origin_allowed(request.headers.get("Origin")):
        return jsonify(error="Request origin is not allowed."), 403
    token = request.cookies.get(ADMIN_SESSION_COOKIE, "")
    if token and len(token) <= 256:
        with connect() as db:
            db.execute(
                """UPDATE public.admin_sessions SET revoked_at = now()
                   WHERE session_hash = %s AND revoked_at IS NULL""",
                (session_hash(token),),
            )
    return clear_admin_session_cookie(jsonify(logged_out=True))


@app.post("/api/auth/change-password")
@limited(10, window=300)
@admin_required
def change_admin_password():
    data = json_object()
    if data is None:
        return jsonify(error="A JSON object is required."), 400
    current_password = data.get("current_password")
    new_password = data.get("new_password")
    if not isinstance(current_password, str) or len(current_password) > 256:
        return jsonify(error="Current password is incorrect."), 400
    if not valid_admin_password(new_password):
        return jsonify(error="New password must be between 12 and 256 characters."), 400
    with connect() as db:
        credential = db.execute(
            "SELECT password_hash FROM public.admin_credentials WHERE id = 1"
        ).fetchone()
        if credential is None or not check_password_hash(credential["password_hash"], current_password):
            return jsonify(error="Current password is incorrect."), 400
        if current_password == new_password:
            return jsonify(error="Choose a password different from the current password."), 400
        db.execute(
            """UPDATE public.admin_credentials
               SET password_hash = %s, password_changed_at = now()
               WHERE id = 1""",
            (generate_password_hash(new_password),),
        )
        db.execute(
            """UPDATE public.admin_sessions SET revoked_at = now()
               WHERE revoked_at IS NULL"""
        )
    return clear_admin_session_cookie(jsonify(password_changed=True))


@app.get("/api/health")
def health():
    return jsonify(status="ok")


@app.get("/api/employees")
@admin_limit
def list_employees():
    with connect() as db:
        rows = db.execute(
            """SELECT e.employee_id, e.employee_code, e.display_name, e.is_active, e.created_at,
                      COUNT(DISTINCT d.device_id) AS device_count
               FROM public.employees e LEFT JOIN public.devices d USING (employee_id)
               GROUP BY e.employee_id ORDER BY e.display_name"""
        ).fetchall()
    return jsonify(rows)


@app.post("/api/employees")
@admin_limit
def create_employee():
    data = json_object()
    if data is None:
        return jsonify(error="A JSON object is required."), 400
    code, error = clean_text(data.get("employee_code"), "employee_code", 80, required=True)
    if error:
        return jsonify(error=error), 400
    name, error = clean_text(data.get("display_name"), "display_name", 160, required=True)
    if error:
        return jsonify(error=error), 400
    try:
        with connect() as db:
            row = db.execute(
                "INSERT INTO public.employees (employee_id, employee_code, display_name) VALUES (%s, %s, %s) RETURNING employee_id, employee_code, display_name, is_active, created_at",
                (uuid4(), code, name),
            ).fetchone()
    except psycopg.errors.UniqueViolation:
        return jsonify(error="An employee with this employee_code already exists."), 409
    return jsonify(row), 201


@app.patch("/api/employees/<employee_id>")
@admin_limit
def update_employee(employee_id):
    try:
        parsed_id = UUID(employee_id)
    except (ValueError, TypeError):
        return jsonify(error="employee_id must be a UUID."), 400
    data = json_object()
    if data is None or not data:
        return jsonify(error="A JSON object with employee fields is required."), 400
    updates = {}
    for field, label, limit in (("employee_code", "employee_code", 80), ("display_name", "display_name", 160)):
        if field in data:
            updates[field], error = clean_text(data[field], label, limit, required=True)
            if error:
                return jsonify(error=error), 400
    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            return jsonify(error="is_active must be true or false."), 400
        updates["is_active"] = data["is_active"]
    if not updates:
        return jsonify(error="Provide employee_code, display_name, or is_active."), 400
    updates["updated_at"] = datetime.now(timezone.utc)
    assignments = ", ".join(f"{column} = %s" for column in updates)
    try:
        with connect() as db:
            row = db.execute(
                f"UPDATE public.employees SET {assignments} WHERE employee_id = %s RETURNING employee_id, employee_code, display_name, is_active, created_at, updated_at",
                (*updates.values(), parsed_id),
            ).fetchone()
    except psycopg.errors.UniqueViolation:
        return jsonify(error="An employee with this employee_code already exists."), 409
    if row is None:
        return jsonify(error="Employee not found."), 404
    return jsonify(row)


@app.delete("/api/employees/<employee_id>")
@admin_limit
def delete_employee(employee_id):
    try:
        parsed_id = UUID(employee_id)
    except (ValueError, TypeError):
        return jsonify(error="employee_id must be a UUID."), 400

    try:
        with connect() as db:
            employee = db.execute(
                "SELECT employee_id FROM public.employees WHERE employee_id = %s FOR UPDATE",
                (parsed_id,),
            ).fetchone()
            if employee is None:
                return jsonify(error="Employee not found."), 404
            db.execute(
                "SELECT device_id FROM public.devices WHERE employee_id = %s FOR UPDATE",
                (parsed_id,),
            ).fetchall()
            deleted_visits = db.execute(
                """DELETE FROM public.visits
                   WHERE employee_id = %s
                      OR device_id IN (SELECT device_id FROM public.devices WHERE employee_id = %s)""",
                (parsed_id, parsed_id),
            ).rowcount
            deleted_devices = db.execute(
                "DELETE FROM public.devices WHERE employee_id = %s",
                (parsed_id,),
            ).rowcount
            db.execute("DELETE FROM public.employees WHERE employee_id = %s", (parsed_id,))
    except psycopg.errors.ForeignKeyViolation:
        return jsonify(error="Related records changed during deletion. Refresh and try again."), 409
    return jsonify(
        employee_id=str(parsed_id),
        deleted_devices=deleted_devices,
        deleted_visits=deleted_visits,
    )


@app.post("/api/devices")
@admin_limit
def create_device():
    data = json_object()
    if data is None:
        return jsonify(error="A JSON object is required."), 400
    device_name, error = clean_text(data.get("device_name"), "device_name", 120, required=True)
    if error:
        return jsonify(error=error), 400
    employee_id = None
    if data.get("employee_id") not in (None, ""):
        employee_id, error = clean_text(data.get("employee_id"), "employee_id", 36, required=True)
        if error:
            return jsonify(error=error), 400
        try:
            employee_id = UUID(employee_id)
        except (ValueError, TypeError):
            return jsonify(error="employee_id must be a UUID."), 400
    windows_username, error = clean_windows_username(data.get("windows_username"))
    if error:
        return jsonify(error=error), 400

    device_id = uuid4()
    token = secrets.token_urlsafe(40)
    with connect() as db:
        if employee_id is not None:
            employee = db.execute("SELECT employee_id FROM public.employees WHERE employee_id = %s AND is_active", (employee_id,)).fetchone()
            if employee is None:
                return jsonify(error="Choose an existing active employee or leave the device unassigned."), 400
        db.execute(
            """INSERT INTO public.devices
                   (device_id, token_hash, employee_id, device_name, windows_username)
               VALUES (%s, %s, %s, %s, %s)""",
            (
                device_id,
                hashlib.sha256(token.encode("utf-8")).hexdigest(),
                employee_id,
                device_name,
                windows_username,
            ),
        )
    return jsonify(
        device={
            "device_id": str(device_id),
            "device_name": device_name,
            "employee_id": employee_id,
            "browser": None,
            "windows_username": windows_username,
        },
        device_token=token,
    ), 201


@app.get("/api/devices")
@admin_limit
def list_devices():
    with connect() as db:
        devices = db.execute(
            """SELECT d.device_id, d.device_name, d.employee_id, d.windows_username, e.employee_code, e.display_name AS employee_name,
                      d.browser, d.created_at, d.last_seen_at, d.revoked_at, COUNT(v.id) AS visit_count
               FROM public.devices d LEFT JOIN public.employees e USING (employee_id)
               LEFT JOIN public.visits v USING (device_id)
               GROUP BY d.device_id, e.employee_code, e.display_name ORDER BY d.created_at DESC"""
        ).fetchall()
    return jsonify(devices)


@app.patch("/api/devices/<device_id>")
@admin_limit
def update_device(device_id):
    try:
        parsed_id = UUID(device_id)
    except (ValueError, TypeError):
        return jsonify(error="device_id must be a UUID."), 400
    data = json_object()
    if data is None:
        return jsonify(error="A JSON object is required."), 400
    if not any(key in data for key in ("device_name", "employee_id", "windows_username", "revoked")):
        return jsonify(error="Provide a device_name, employee_id, windows_username, or revoked value."), 400
    updates = {}
    if "device_name" in data:
        updates["device_name"], error = clean_text(data["device_name"], "device_name", 120, required=True)
        if error:
            return jsonify(error=error), 400
    if "employee_id" in data:
        if data["employee_id"] in (None, ""):
            updates["employee_id"] = None
        else:
            updates["employee_id"], error = clean_text(data["employee_id"], "employee_id", 36, required=True)
            if error:
                return jsonify(error=error), 400
            try:
                updates["employee_id"] = UUID(updates["employee_id"])
            except (ValueError, TypeError):
                return jsonify(error="employee_id must be a UUID."), 400
    if "windows_username" in data:
        updates["windows_username"], error = clean_windows_username(data["windows_username"])
        if error:
            return jsonify(error=error), 400
    if "revoked" in data:
        if not isinstance(data["revoked"], bool):
            return jsonify(error="revoked must be true or false."), 400
        if not data["revoked"]:
            return jsonify(error="A revoked credential cannot be re-enabled. Rotate it to issue a replacement token."), 400
        updates["revoked_at"] = datetime.now(timezone.utc)
    assignments = ", ".join(f"{column} = %s" for column in updates)
    with connect() as db:
        if "employee_id" in updates and updates["employee_id"] is not None and db.execute("SELECT 1 FROM public.employees WHERE employee_id = %s AND is_active", (updates["employee_id"],)).fetchone() is None:
            return jsonify(error="Choose an existing active employee."), 400
        row = db.execute(
            f"UPDATE public.devices SET {assignments} WHERE device_id = %s RETURNING device_id, device_name, employee_id, windows_username, browser, revoked_at",
            (*updates.values(), parsed_id),
        ).fetchone()
    if row is None:
        return jsonify(error="Device not found."), 404
    return jsonify(row)


@app.delete("/api/devices/<device_id>")
@admin_limit
def delete_device(device_id):
    try:
        parsed_id = UUID(device_id)
    except (ValueError, TypeError):
        return jsonify(error="device_id must be a UUID."), 400

    try:
        with connect() as db:
            device = db.execute(
                "SELECT device_id FROM public.devices WHERE device_id = %s FOR UPDATE",
                (parsed_id,),
            ).fetchone()
            if device is None:
                return jsonify(error="Device not found."), 404
            deleted_visits = db.execute(
                "DELETE FROM public.visits WHERE device_id = %s",
                (parsed_id,),
            ).rowcount
            db.execute("DELETE FROM public.devices WHERE device_id = %s", (parsed_id,))
    except psycopg.errors.ForeignKeyViolation:
        return jsonify(error="Related records changed during deletion. Refresh and try again."), 409
    return jsonify(device_id=str(parsed_id), deleted_visits=deleted_visits)


@app.post("/api/devices/<device_id>/rotate-token")
@admin_limit
def rotate_device_token(device_id):
    try:
        parsed_id = UUID(device_id)
    except (ValueError, TypeError):
        return jsonify(error="device_id must be a UUID."), 400
    token = secrets.token_urlsafe(40)
    with connect() as db:
        row = db.execute(
            """UPDATE public.devices
               SET token_hash = %s, revoked_at = NULL
               WHERE device_id = %s RETURNING device_id""",
            (hashlib.sha256(token.encode("utf-8")).hexdigest(), parsed_id),
        ).fetchone()
    if row is None:
        return jsonify(error="Device not found."), 404
    return jsonify(device_id=str(row["device_id"]), device_token=token)


@app.post("/api/visits")
@limited(180)
def record_visit():
    data = json_object()
    if data is None:
        return jsonify(error="A JSON object is required."), 400
    url = data.get("url")
    if not isinstance(url, str) or not url or len(url) > 4096 or url != url.strip():
        return jsonify(error="url must be a URL string of at most 4096 characters without surrounding whitespace."), 400
    try:
        parsed = urlparse(url)
        hostname = parsed.hostname
        if parsed.port is not None and not 1 <= parsed.port <= 65535:
            raise ValueError("invalid port")
        normalized_host = normalize_hostname(hostname) if hostname else ""
    except (ValueError, UnicodeError):
        return jsonify(error="url must be a valid http or https URL."), 400
    if parsed.scheme.lower() not in ("http", "https") or not normalized_host or parsed.username or parsed.password:
        return jsonify(error="url must be an http or https URL without embedded credentials."), 400
    client_domain = data.get("domain")
    if client_domain is not None:
        if not isinstance(client_domain, str):
            return jsonify(error="domain must be a hostname string."), 400
        try:
            client_domain = normalize_hostname(client_domain)
        except (ValueError, UnicodeError):
            return jsonify(error="domain must be a valid hostname."), 400
        if client_domain != normalized_host:
            return jsonify(error="domain must match the hostname derived from url."), 400
    title, error = clean_text(data.get("title", ""), "title", 500)
    if error:
        return jsonify(error=error), 400
    transition, error = clean_text(data.get("transition", "navigate"), "transition", 80, required=True)
    if error:
        return jsonify(error=error), 400
    browser, error = clean_text(data.get("browser"), "browser", 40, required=True)
    if error:
        return jsonify(error=error), 400
    if browser not in ("Google Chrome", "Microsoft Edge"):
        return jsonify(error="browser must be Google Chrome or Microsoft Edge."), 400
    visited_at = valid_timestamp(data.get("visited_at"))
    if visited_at is None:
        return jsonify(error="visited_at must be an ISO 8601 timestamp with a timezone."), 400
    capture_terms = data.get("capture_search_terms", False)
    if not isinstance(capture_terms, bool):
        return jsonify(error="capture_search_terms must be true or false."), 400
    activity_type, search_engine, search_query = classify_search(url, capture_terms)

    with connect() as db:
        device = device_from_request(db)
        if device is None:
            return jsonify(error="Unauthorized device. Enroll this extension and configure its device token."), 401
        allowed, retry_after = limiter.allow(f"device:{device['device_id']}", 120)
        if not allowed:
            response = jsonify(error="Device rate limit exceeded. Try again shortly.")
            response.status_code = 429
            response.headers["Retry-After"] = str(retry_after)
            return response
        if host_is_excluded(normalized_host, COLLECTION_EXCLUDED_DOMAINS):
            return jsonify(excluded=True), 202
        if VISIT_RETENTION_DAYS > 0:
            db.execute(
                "DELETE FROM public.visits WHERE visited_at < now() - (%s * interval '1 day')",
                (VISIT_RETENTION_DAYS,),
            )
        row = db.execute(
            """INSERT INTO public.visits
                (url, title, domain, domain_host, windows_username, device_hostname, browser, transition, visited_at,
                 device_id, employee_id, activity_type, search_engine, search_query)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
               ON CONFLICT (url, visited_at) DO NOTHING RETURNING *""",
            (url, title or "", f"{normalized_host}\\{device['windows_username']}" if device["windows_username"] else normalized_host,
             normalized_host, device["windows_username"], socket.gethostname()[:255], browser, transition,
             visited_at, device["device_id"], device["employee_id"], activity_type, search_engine, search_query),
        ).fetchone()
        if row is None:
            row = db.execute(
                "SELECT * FROM public.visits WHERE url = %s AND visited_at = %s", (url, visited_at)
            ).fetchone()
        db.execute(
            "UPDATE public.devices SET browser = %s, last_seen_at = now() WHERE device_id = %s",
            (browser, device["device_id"]),
        )
    return jsonify(row), 201


def visit_filters():
    conditions = []
    params = []
    for query_key, column, max_len in (("q", "search_text", 200), ("domain", "domain_host", 253),
                                        ("employee_id", "employee_id", 36), ("activity_type", "activity_type", 10)):
        value = request.args.get(query_key, "").strip()
        if len(value) > max_len:
            return None, None, f"{query_key} is too long."
        if value:
            if column == "search_text":
                conditions.append("(v.domain_host ILIKE %s OR COALESCE(v.windows_username, '') ILIKE %s OR v.title ILIKE %s OR v.url ILIKE %s OR COALESCE(v.search_query, '') ILIKE %s)")
                params.extend([f"%{value}%"] * 5)
            else:
                if column == "employee_id":
                    try:
                        value = UUID(value)
                    except ValueError:
                        return None, None, "employee_id must be a UUID."
                if column == "activity_type" and value not in ("page", "search"):
                    return None, None, "activity_type must be page or search."
                conditions.append(f"v.{column} = %s")
                params.append(value)
    device_id = request.args.get("device_id", "").strip()
    if device_id:
        try:
            params.append(UUID(device_id))
        except ValueError:
            return None, None, "device_id must be a UUID."
        conditions.append("v.device_id = %s")
    for query_key, operator in (("from", ">="), ("to", "<")):
        value = request.args.get(query_key)
        if value:
            timestamp = valid_timestamp(value)
            if timestamp is None:
                return None, None, f"{query_key} must be an ISO 8601 timestamp with a timezone."
            conditions.append(f"v.visited_at {operator} %s")
            params.append(timestamp)
    where = " WHERE " + " AND ".join(conditions) if conditions else ""
    return where, params, None


@app.get("/api/visits")
@admin_limit
def list_visits():
    where, params, error = visit_filters()
    if error:
        return jsonify(error=error), 400
    limit = request.args.get("limit", default=100, type=int)
    limit = min(max(limit or 100, 1), 500)
    with connect() as db:
        rows = db.execute(
            f"SELECT v.* FROM public.visits v{where} ORDER BY v.visited_at DESC LIMIT %s", (*params, limit)
        ).fetchall()
    return jsonify(rows)


@app.get("/api/summary")
@admin_limit
def summary():
    where, params, error = visit_filters()
    if error:
        return jsonify(error=error), 400
    with connect() as db:
        total = db.execute(f"SELECT COUNT(*) AS count FROM public.visits v{where}", params).fetchone()["count"]
        domains = db.execute(f"SELECT COUNT(DISTINCT v.domain_host) AS count FROM public.visits v{where}", params).fetchone()["count"]
        top = db.execute(
            f"SELECT v.domain_host AS domain, COUNT(*) AS visits FROM public.visits v{where} GROUP BY v.domain_host ORDER BY visits DESC LIMIT 8",
            params,
        ).fetchall()
    return jsonify(total_visits=total, unique_sites=domains, top_sites=top)


@app.get("/api/analytics/domains")
@admin_limit
def domain_analytics():
    where, params, error = visit_filters()
    if error:
        return jsonify(error=error), 400
    limit = min(max(request.args.get("limit", 100, type=int) or 100, 1), 500)
    with connect() as db:
        rows = db.execute(
            f"""SELECT v.domain_host AS domain, COUNT(*) AS visits, COUNT(DISTINCT v.device_id) AS devices,
                       COUNT(DISTINCT v.employee_id) AS employees, MAX(v.visited_at) AS last_visited
                FROM public.visits v{where} GROUP BY v.domain_host
                ORDER BY visits DESC, v.domain_host LIMIT %s""",
            (*params, limit),
        ).fetchall()
    return jsonify(rows)


@app.get("/api/analytics/searches")
@admin_limit
def search_analytics():
    where, params, error = visit_filters()
    if error:
        return jsonify(error=error), 400
    search_where = (where + " AND " if where else " WHERE ") + "v.activity_type = 'search'"
    with connect() as db:
        engines = db.execute(
            f"SELECT COALESCE(v.search_engine, 'unknown') AS search_engine, COUNT(*) AS searches FROM public.visits v{search_where} GROUP BY 1 ORDER BY searches DESC",
            params,
        ).fetchall()
        queries = db.execute(
            f"""SELECT v.search_query, v.search_engine, COUNT(*) AS searches, MAX(v.visited_at) AS last_searched
                FROM public.visits v{search_where} AND v.search_query IS NOT NULL
                GROUP BY v.search_query, v.search_engine ORDER BY searches DESC, last_searched DESC LIMIT 50""",
            params,
        ).fetchall()
    return jsonify(engines=engines, queries=queries)


@app.delete("/api/visits")
@admin_limit
def clear_visits():
    with connect() as db:
        db.execute("DELETE FROM public.visits")
    return jsonify(deleted=True)



if __name__ == "__main__":
    host = os.environ.get("TRAILMARK_HOST", "127.0.0.1").strip()

    try:
        port = int(os.environ.get("TRAILMARK_PORT", "5000"))
    except ValueError as error:
        raise RuntimeError("TRAILMARK_PORT must be an integer.") from error

    if not 1 <= port <= 65535:
        raise RuntimeError("TRAILMARK_PORT must be between 1 and 65535.")

    tls_cert = os.environ.get("TRAILMARK_TLS_CERT", "").strip()
    tls_key = os.environ.get("TRAILMARK_TLS_KEY", "").strip()

    allow_lan_http = (
        os.environ.get("TRAILMARK_ALLOW_LAN_HTTP", "").lower() == "true"
    )

    if bool(tls_cert) != bool(tls_key):
        raise RuntimeError(
            "Set both TRAILMARK_TLS_CERT and TRAILMARK_TLS_KEY to enable HTTPS."
        )

    ssl_context = (tls_cert, tls_key) if tls_cert else None

    if ssl_context is None:
        try:
            is_loopback = ipaddress.ip_address(host).is_loopback
        except ValueError:
            is_loopback = host.lower() == "localhost"

        if not is_loopback:
            if not allow_lan_http:
                raise RuntimeError(
                    "A non-loopback TRAILMARK_HOST requires HTTPS. "
                    "For controlled LAN testing only, set "
                    "TRAILMARK_ALLOW_LAN_HTTP=true."
                )

            try:
                is_private = ipaddress.ip_address(host).is_private
            except ValueError:
                is_private = False

            if not is_private and host != "0.0.0.0":
                raise RuntimeError(
                    "LAN HTTP testing is only allowed on private IP addresses."
                )

    app.run(host=host, port=port, debug=False, ssl_context=ssl_context)
