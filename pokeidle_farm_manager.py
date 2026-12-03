#!/usr/bin/env python3
"""Local Web UI for launching four isolated browser sessions.

This utility does not automate gameplay or communicate with PokeIdle.
"""

from __future__ import annotations

import argparse
import errno
import json
import os
import platform
import secrets
import shutil
import subprocess
import sys
import threading
import webbrowser
from dataclasses import dataclass
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

APP_NAME = "PokeIdle Farm Manager"
APP_SLUG = "PokeIdleFarmManager"
APP_VERSION = "0.1.0"
DEFAULT_PORT = 8765
APP_ROOT = Path(__file__).resolve().parent
WEB_DIR = APP_ROOT / "web"
ACCOUNT_SLOTS = (
    ("main", "Main", "Main account"),
    ("farm-1", "Farm 1", "Farm account 1"),
    ("farm-2", "Farm 2", "Farm account 2"),
    ("farm-3", "Farm 3", "Farm account 3"),
)


def app_data_dir() -> Path:
    if os.name == "nt":
        base = Path(os.environ.get("APPDATA", Path.home()))
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config"))
    location = base / APP_SLUG
    location.mkdir(parents=True, exist_ok=True)
    return location


APP_DIR = app_data_dir()
CONFIG_PATH = APP_DIR / "config.json"
PROFILES_DIR = APP_DIR / "browser_profiles"
PROFILES_DIR.mkdir(parents=True, exist_ok=True)


@dataclass(frozen=True)
class BrowserSpec:
    key: str
    label: str
    engine: str


BROWSERS = {
    "chrome": BrowserSpec("chrome", "Google Chrome", "chromium"),
    "edge": BrowserSpec("edge", "Microsoft Edge", "chromium"),
    "brave": BrowserSpec("brave", "Brave", "chromium"),
    "chromium": BrowserSpec("chromium", "Chromium", "chromium"),
    "firefox": BrowserSpec("firefox", "Mozilla Firefox", "firefox"),
}


def browser_candidates() -> dict[str, list[Path | str]]:
    """List common executable locations, ordered by browser preference."""
    system = platform.system()
    if system == "Windows":
        bases = [Path(value) for name in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")
                 if (value := os.environ.get(name))]

        def windows_paths(relative: str) -> list[Path]:
            return [base / relative for base in bases]

        return {
            "chrome": windows_paths("Google/Chrome/Application/chrome.exe"),
            "edge": windows_paths("Microsoft/Edge/Application/msedge.exe"),
            "brave": windows_paths("BraveSoftware/Brave-Browser/Application/brave.exe"),
            "chromium": ["chromium", "chromium-browser"],
            "firefox": windows_paths("Mozilla Firefox/firefox.exe"),
        }
    if system == "Darwin":
        return {
            "chrome": ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
            "edge": ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
            "brave": ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
            "chromium": ["/Applications/Chromium.app/Contents/MacOS/Chromium", "chromium"],
            "firefox": ["/Applications/Firefox.app/Contents/MacOS/firefox", "firefox"],
        }
    return {
        "chrome": ["google-chrome", "google-chrome-stable"],
        "edge": ["microsoft-edge", "microsoft-edge-stable"],
        "brave": ["brave-browser", "brave"],
        "chromium": ["chromium", "chromium-browser"],
        "firefox": ["firefox"],
    }


def find_browser(preferred: str = "", allow_fallback: bool = True) -> tuple[str, str]:
    order = [preferred] if preferred in BROWSERS else []
    if allow_fallback:
        order.extend(key for key in BROWSERS if key not in order)
    candidates = browser_candidates()
    for key in order:
        for candidate in candidates[key]:
            path = Path(candidate)
            if path.is_file():
                return key, str(path)
            resolved = shutil.which(str(candidate))
            if resolved:
                return key, resolved
    return "chrome", ""


def default_config() -> dict[str, Any]:
    browser_key, browser_path = find_browser()
    return {
        "game_url": "",
        "browser": {"kind": browser_key, "path": browser_path},
        "accounts": [{"id": account_id, "name": name, "role": role} for account_id, name, role in ACCOUNT_SLOTS],
    }


def normalized_config(raw: Any) -> dict[str, Any]:
    """Validate stored/user supplied settings and retain only supported fields."""
    defaults = default_config()
    raw = raw if isinstance(raw, dict) else {}
    legacy_path = raw.get("chrome_path", "")
    raw_browser = raw.get("browser") if isinstance(raw.get("browser"), dict) else {}
    kind = str(raw_browser.get("kind", "chrome")).lower()
    kind = kind if kind in BROWSERS else "chrome"
    path = str(raw_browser.get("path", legacy_path)).strip()
    existing = raw.get("accounts") if isinstance(raw.get("accounts"), list) else []
    # Version 1 stored three Farm entries without stable IDs. Preserve those
    # names in Farm 1–3 and create a fresh Main entry during migration.
    legacy_accounts = bool(existing) and not all(isinstance(item, dict) and "id" in item for item in existing)
    accounts: list[dict[str, str]] = []
    for index, (account_id, default_name, role) in enumerate(ACCOUNT_SLOTS):
        source_index = index - 1 if legacy_accounts else index
        candidate = existing[source_index] if 0 <= source_index < len(existing) and isinstance(existing[source_index], dict) else {}
        name = str(candidate.get("name", default_name)).strip()[:80] or default_name
        accounts.append({"id": account_id, "name": name, "role": role})
    return {
        "game_url": str(raw.get("game_url", defaults["game_url"])).strip(),
        "browser": {"kind": kind, "path": path},
        "accounts": accounts,
    }


def load_config() -> dict[str, Any]:
    if not CONFIG_PATH.exists():
        return default_config()
    try:
        return normalized_config(json.loads(CONFIG_PATH.read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError, TypeError):
        return default_config()


def save_config(config: dict[str, Any]) -> None:
    temporary = CONFIG_PATH.with_suffix(".tmp")
    temporary.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.replace(CONFIG_PATH)


def valid_game_url(value: str) -> bool:
    try:
        parsed = urlparse(value)
        return parsed.scheme in {"http", "https"} and bool(parsed.netloc)
    except ValueError:
        return False


def open_path(path: Path) -> None:
    if os.name == "nt":
        os.startfile(str(path))  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(path)])
    else:
        subprocess.Popen(["xdg-open", str(path)])


class Manager:
    def __init__(self) -> None:
        self.config = load_config()
        self.lock = threading.Lock()
        self.status = {account_id: "Not launched" for account_id, _, _ in ACCOUNT_SLOTS}
        self.processes: dict[str, Any] = {}

    def public_config(self) -> dict[str, Any]:
        with self.lock:
            return self.config.copy()

    def update_config(self, settings: Any) -> dict[str, Any]:
        config = normalized_config(settings)
        with self.lock:
            self.config = config
            save_config(config)
            return self.config.copy()

    def reset_config(self) -> dict[str, Any]:
        config = default_config()
        with self.lock:
            self.config = config
            save_config(config)
            return self.config.copy()

    def _prepared(self) -> tuple[str, str, BrowserSpec]:
        with self.lock:
            config = self.config.copy()
            browser = dict(config["browser"])
        url = config["game_url"]
        path = browser["path"]
        if not valid_game_url(url):
            raise ValueError("Enter the official game URL, including https://.")
        if not path or not Path(path).is_file():
            raise ValueError("Select a valid browser executable before launching.")
        return path, url, BROWSERS[browser["kind"]]

    def launch(self, account_id: str) -> str:
        if account_id not in {slot[0] for slot in ACCOUNT_SLOTS}:
            raise ValueError("Unknown account slot.")
        executable, url, browser = self._prepared()
        profile_dir = PROFILES_DIR / account_id
        profile_dir.mkdir(parents=True, exist_ok=True)
        if browser.engine == "firefox":
            command = [executable, "-no-remote", "-profile", str(profile_dir), url]
        else:
            command = [executable, f"--user-data-dir={profile_dir}", "--profile-directory=Default", "--new-window", "--no-first-run", "--no-default-browser-check", url]
        try:
            process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=(os.name != "nt"))
        except OSError as exc:
            raise RuntimeError(f"Could not start {browser.label}: {exc}") from exc
        with self.lock:
            self.processes[account_id] = process
            self.status[account_id] = self._process_status(process)
        return f"Browser process started for {account_id}."

    def launch_all(self) -> None:
        def worker() -> None:
            for account_id, _, _ in ACCOUNT_SLOTS:
                try:
                    self.launch(account_id)
                except (ValueError, RuntimeError):
                    with self.lock:
                        self.status[account_id] = "Launch failed"
                threading.Event().wait(1.2)

        threading.Thread(target=worker, name="launch-all", daemon=True).start()

    def status_snapshot(self) -> dict[str, str]:
        with self.lock:
            for account_id, process in self.processes.items():
                self.status[account_id] = self._process_status(process)
            return dict(self.status)

    @staticmethod
    def _process_status(process: Any) -> str:
        exit_code = process.poll()
        if exit_code is None:
            return "Browser process running"
        return f"Browser process exited (code {exit_code})"


class RequestHandler(BaseHTTPRequestHandler):
    server_version = "PokeIdleFarmManager/2"
    manager: Manager
    access_token: str | None

    def log_message(self, format: str, *args: Any) -> None:
        print(f"[{self.log_date_time_string()}] {format % args}")

    def _json(self, status: HTTPStatus, payload: Any) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self) -> Any:
        length = int(self.headers.get("Content-Length", "0"))
        if length > 1_000_000:
            raise ValueError("Request body is too large.")
        return json.loads(self.rfile.read(length).decode("utf-8")) if length else {}

    def _authorized(self, query: dict[str, list[str]]) -> bool:
        if not self.access_token:
            return True
        supplied = self.headers.get("X-Access-Token", "") or query.get("token", [""])[0]
        return secrets.compare_digest(supplied, self.access_token)

    def _static(self, requested: str) -> None:
        name = "index.html" if requested == "/" else requested.removeprefix("/")
        if ".." in Path(name).parts:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        path = WEB_DIR / name
        content_types = {
            ".html": "text/html; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".png": "image/png",
            ".woff2": "font/woff2",
        }
        if not path.is_file() or path.suffix not in content_types:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        body = path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_types[path.suffix])
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        if parsed.path.startswith("/api/"):
            if not self._authorized(query):
                self._json(HTTPStatus.UNAUTHORIZED, {"error": "Unauthorized"})
            elif parsed.path == "/api/config":
                self._json(HTTPStatus.OK, self.manager.public_config())
            elif parsed.path == "/api/status":
                self._json(HTTPStatus.OK, {
                    "accounts": self.manager.status_snapshot(),
                    "data_directory": str(APP_DIR),
                    "version": APP_VERSION,
                })
            elif parsed.path == "/api/browsers":
                self._json(HTTPStatus.OK, {"browsers": [{"key": item.key, "label": item.label} for item in BROWSERS.values()]})
            else:
                self._json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})
            return
        self._static(parsed.path)

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        if not parsed.path.startswith("/api/"):
            self._json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})
            return
        if not self._authorized(query):
            self._json(HTTPStatus.UNAUTHORIZED, {"error": "Unauthorized"})
            return
        try:
            body = self._read_json()
            if parsed.path == "/api/config":
                self._json(HTTPStatus.OK, self.manager.update_config(body))
            elif parsed.path == "/api/config/reset":
                self._json(HTTPStatus.OK, self.manager.reset_config())
            elif parsed.path == "/api/launch":
                self._json(HTTPStatus.OK, {"message": self.manager.launch(str(body.get("account_id", "")))})
            elif parsed.path == "/api/launch-all":
                self.manager._prepared()
                self.manager.launch_all()
                self._json(HTTPStatus.ACCEPTED, {"message": "Launch requested for all four accounts."})
            elif parsed.path == "/api/detect-browser":
                requested_kind = str(body.get("kind", "")).lower()
                if requested_kind not in BROWSERS:
                    raise ValueError("Choose a supported browser before auto-detecting it.")
                kind, executable = find_browser(requested_kind, allow_fallback=False)
                if not executable:
                    raise ValueError(
                        f"Could not find {BROWSERS[requested_kind].label} automatically. "
                        "Enter its executable path manually or choose a different browser."
                    )
                self._json(HTTPStatus.OK, {
                    "kind": kind,
                    "path": executable,
                    "message": f"Found {BROWSERS[kind].label}. Save settings to keep this path.",
                })
            elif parsed.path == "/api/open-folder":
                account_id = str(body.get("account_id", ""))
                path = APP_DIR if body.get("scope") == "data" else PROFILES_DIR / account_id
                if path != APP_DIR and account_id not in {slot[0] for slot in ACCOUNT_SLOTS}:
                    raise ValueError("Unknown account slot.")
                path.mkdir(parents=True, exist_ok=True)
                open_path(path)
                self._json(HTTPStatus.OK, {"message": "Folder opened."})
            else:
                self._json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})
        except (ValueError, RuntimeError, OSError, json.JSONDecodeError) as exc:
            self._json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Launch PokeIdle browser profiles through a local Web UI.")
    parser.add_argument("--version", action="version", version=f"%(prog)s {APP_VERSION}")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface to bind (default: 127.0.0.1).")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"TCP port to use (default: {DEFAULT_PORT}).")
    parser.add_argument("--listen", action="store_true", help="Listen on all network interfaces (0.0.0.0).")
    parser.add_argument("--access-token", help="Protect the Web UI/API when sharing it on a network.")
    parser.add_argument("--no-browser", action="store_true", help="Do not open the Web UI automatically.")
    return parser.parse_args()


def create_server(host: str, port: int) -> ThreadingHTTPServer:
    """Create the local server with a clear message for startup failures."""
    try:
        return ThreadingHTTPServer((host, port), RequestHandler)
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            message = (
                f"Port {port} is already in use. Close the other application or start "
                f"{APP_NAME} with --port {port + 1}."
            )
        else:
            message = f"Could not start {APP_NAME} on {host}:{port}: {exc.strerror or exc}."
        raise SystemExit(message) from None


def main() -> None:
    args = parse_args()
    if not 1 <= args.port <= 65535:
        raise SystemExit("--port must be between 1 and 65535.")
    host = "0.0.0.0" if args.listen else args.host
    RequestHandler.manager = Manager()
    RequestHandler.access_token = args.access_token
    server = create_server(host, args.port)
    display_host = "localhost" if host in {"127.0.0.1", "0.0.0.0"} else host
    url = f"http://{display_host}:{args.port}/"
    if args.access_token:
        url += f"?token={args.access_token}"
    print(f"{APP_NAME} is running at {url}")
    if args.listen and not args.access_token:
        print("Warning: --listen exposes launch controls to your local network. Use --access-token.")
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
