import tempfile
import unittest
import json
from errno import EADDRINUSE
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import MagicMock, patch

import pokeidle_farm_manager as manager


class ConfigTests(unittest.TestCase):
    def test_readme_references_existing_public_resources(self):
        root = Path(__file__).resolve().parents[1]
        for relative_path in ("CHANGELOG.md", "CONTRIBUTING.md", "LOCALIZATION.md", "SECURITY.md", "LICENSE", "docs/images/dashboard-preview.png", "wiki"):
            self.assertTrue((root / relative_path).exists(), f"Missing README resource: {relative_path}")

    def test_locale_bundles_share_the_english_source_keys(self):
        root = Path(__file__).resolve().parents[1]
        locale_dir = root / "web" / "locales"
        english = json.loads((locale_dir / "en.json").read_text(encoding="utf-8"))
        locale_names = json.loads((locale_dir / "index.json").read_text(encoding="utf-8"))
        locale_files = {path.stem for path in locale_dir.glob("*.json") if path.name != "index.json"}
        self.assertEqual(set(locale_names), locale_files)
        self.assertIn("en", locale_names)
        for locale in sorted(locale_files - {"en"}):
            with self.subTest(locale=locale):
                translated = json.loads((locale_dir / f"{locale}.json").read_text(encoding="utf-8"))
                self.assertEqual(set(translated), set(english))
                self.assertTrue(all(isinstance(value, str) and value for value in translated.values()))

    def test_localization_ui_has_english_default_and_translatable_language_picker(self):
        root = Path(__file__).resolve().parents[1]
        page = (root / "web" / "index.html").read_text(encoding="utf-8")
        app = (root / "web" / "app.js").read_text(encoding="utf-8")
        self.assertIn('<html lang="en">', page)
        self.assertIn('id="language"', page)
        self.assertIn('fetch("locales/index.json"', app)
        self.assertIn('fetch("locales/en.json"', app)
        self.assertIn("pokeidle-farm-manager-locale", app)

    def test_mobile_styles_keep_controls_touch_friendly(self):
        stylesheet = (Path(__file__).resolve().parents[1] / "web" / "styles.css").read_text(encoding="utf-8")
        self.assertIn("min-height: 44px", stylesheet)
        self.assertIn("@media (max-width: 680px)", stylesheet)
        self.assertIn("@media (max-width: 420px)", stylesheet)
        self.assertIn(".account-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }", stylesheet)
        self.assertIn(":focus-visible", stylesheet)

    def test_reset_config_endpoint_preserves_browser_profiles(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config_path = root / "config.json"
            profile_marker = root / "browser_profiles" / "main" / "keep.txt"
            profile_marker.parent.mkdir(parents=True)
            profile_marker.write_text("profile data", encoding="utf-8")
            manager.RequestHandler.manager = manager.Manager()
            manager.RequestHandler.manager.config = manager.normalized_config({
                "game_url": "https://example.com/play",
                "accounts": [{"id": "main", "name": "Custom Main"}],
            })
            manager.RequestHandler.access_token = None
            expected = manager.normalized_config({})
            server = manager.ThreadingHTTPServer(("127.0.0.1", 0), manager.RequestHandler)
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                request = Request(
                    f"http://127.0.0.1:{server.server_address[1]}/api/config/reset",
                    data=b"{}",
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with patch.object(manager, "CONFIG_PATH", config_path), patch.object(manager, "default_config", return_value=expected):
                    with urlopen(request) as response:
                        reset_config = json.loads(response.read().decode("utf-8"))
                self.assertEqual(reset_config, expected)
                self.assertEqual(json.loads(config_path.read_text(encoding="utf-8")), expected)
                self.assertTrue(profile_marker.exists())
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=2)

    def test_command_line_options_parse_host_port_and_token(self):
        with patch.object(manager.sys, "argv", ["pokeidle_farm_manager.py", "--host", "192.168.1.50", "--port", "9123", "--access-token", "test-token", "--no-browser"]):
            args = manager.parse_args()
        self.assertEqual(args.host, "192.168.1.50")
        self.assertEqual(args.port, 9123)
        self.assertEqual(args.access_token, "test-token")
        self.assertTrue(args.no_browser)
        self.assertFalse(args.listen)

    def test_listen_mode_binds_all_interfaces_and_preserves_token(self):
        server = MagicMock()
        server.serve_forever.side_effect = KeyboardInterrupt
        output = StringIO()
        with patch.object(manager.sys, "argv", ["pokeidle_farm_manager.py", "--host", "127.0.0.9", "--port", "9123", "--listen", "--access-token", "test-token", "--no-browser"]), patch.object(manager, "create_server", return_value=server) as create, patch.object(manager.webbrowser, "open") as open_browser, redirect_stdout(output):
            manager.main()
        create.assert_called_once_with("0.0.0.0", 9123)
        self.assertEqual(manager.RequestHandler.access_token, "test-token")
        open_browser.assert_not_called()
        server.server_close.assert_called_once()
        self.assertIn("Shutting down.", output.getvalue())

    def test_browser_detection_endpoint_reports_the_selected_browser(self):
        manager.RequestHandler.manager = manager.Manager()
        manager.RequestHandler.access_token = None
        server = manager.ThreadingHTTPServer(("127.0.0.1", 0), manager.RequestHandler)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            request = Request(
                f"http://127.0.0.1:{server.server_address[1]}/api/detect-browser",
                data=json.dumps({"kind": "firefox"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with patch.object(manager, "find_browser", return_value=("firefox", "C:/Program Files/Mozilla Firefox/firefox.exe")) as find:
                with urlopen(request) as response:
                    payload = json.loads(response.read().decode("utf-8"))
            find.assert_called_once_with("firefox", allow_fallback=False)
            self.assertEqual(payload["kind"], "firefox")
            self.assertIn("Found Mozilla Firefox", payload["message"])
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_browser_detection_endpoint_explains_when_a_browser_is_missing(self):
        manager.RequestHandler.manager = manager.Manager()
        manager.RequestHandler.access_token = None
        server = manager.ThreadingHTTPServer(("127.0.0.1", 0), manager.RequestHandler)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            request = Request(
                f"http://127.0.0.1:{server.server_address[1]}/api/detect-browser",
                data=json.dumps({"kind": "firefox"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with patch.object(manager, "find_browser", return_value=("firefox", "")):
                with self.assertRaises(HTTPError) as error:
                    urlopen(request)
            payload = json.loads(error.exception.read().decode("utf-8"))
            self.assertEqual(error.exception.code, 400)
            self.assertIn("Could not find Mozilla Firefox", payload["error"])
            self.assertIn("Enter its executable path manually", payload["error"])
            error.exception.close()
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_busy_port_has_a_friendly_startup_message(self):
        with patch.object(manager, "ThreadingHTTPServer", side_effect=OSError(EADDRINUSE, "Address already in use")), self.assertRaises(SystemExit) as exit_code:
            manager.create_server("127.0.0.1", 8765)
        self.assertIn("Port 8765 is already in use", str(exit_code.exception))
        self.assertIn("--port 8766", str(exit_code.exception))

    def test_version_option_uses_single_application_version(self):
        output = StringIO()
        with patch.object(manager.sys, "argv", ["pokeidle_farm_manager.py", "--version"]), redirect_stdout(output), self.assertRaises(SystemExit) as exit_code:
            manager.parse_args()
        self.assertEqual(exit_code.exception.code, 0)
        self.assertIn(manager.APP_VERSION, output.getvalue())

    def test_launchers_use_safe_official_update_checks(self):
        root = Path(__file__).resolve().parents[1]
        windows_launcher = (root / "Launch_Manager.bat").read_text(encoding="utf-8")
        unix_launcher = (root / "launch_manager.sh").read_text(encoding="utf-8")
        for launcher in (windows_launcher, unix_launcher):
            self.assertIn("https://github.com/SoletherPy/PokeIdleFarmManager.git", launcher)
            self.assertIn("POKEIDLE_MANAGER_SKIP_UPDATE", launcher)
            self.assertIn("git fetch", launcher)
            self.assertIn("git merge --ff-only", launcher)
        self.assertIn("py pokeidle_farm_manager.py %*", windows_launcher)
        self.assertIn('exec python3 pokeidle_farm_manager.py "$@"', unix_launcher)

    def test_default_has_main_and_three_farms(self):
        config = manager.default_config()
        self.assertEqual([item["id"] for item in config["accounts"]], ["main", "farm-1", "farm-2", "farm-3"])

    def test_legacy_config_migrates_to_four_accounts(self):
        config = manager.normalized_config({"chrome_path": "C:/chrome.exe", "accounts": [{"name": "Old farm"}]})
        self.assertEqual(config["browser"]["path"], "C:/chrome.exe")
        self.assertEqual(len(config["accounts"]), 4)
        self.assertEqual(config["accounts"][0]["name"], "Main")
        self.assertEqual(config["accounts"][1]["name"], "Old farm")

    def test_url_validation(self):
        self.assertTrue(manager.valid_game_url("https://example.com/play"))
        self.assertFalse(manager.valid_game_url("example.com"))

    def test_firefox_uses_isolated_profile(self):
        app = manager.Manager()
        app.config = manager.normalized_config({"game_url": "https://example.com", "browser": {"kind": "firefox", "path": "C:/firefox.exe"}})
        with tempfile.TemporaryDirectory() as directory, patch.object(manager, "PROFILES_DIR", Path(directory)), patch("pokeidle_farm_manager.Path.is_file", return_value=True), patch("pokeidle_farm_manager.subprocess.Popen") as launch:
            app.launch("main")
        command = launch.call_args.args[0]
        self.assertIn("-profile", command)
        self.assertIn("-no-remote", command)

    def test_status_reports_the_latest_browser_process_without_profile_access(self):
        app = manager.Manager()
        app.config = manager.normalized_config({"game_url": "https://example.com", "browser": {"kind": "chrome", "path": "C:/chrome.exe"}})
        process = MagicMock()
        process.poll.return_value = None
        with tempfile.TemporaryDirectory() as directory, patch.object(manager, "PROFILES_DIR", Path(directory)), patch("pokeidle_farm_manager.Path.is_file", return_value=True), patch("pokeidle_farm_manager.subprocess.Popen", return_value=process):
            app.launch("main")
        self.assertEqual(app.status_snapshot()["main"], "Browser process running")
        process.poll.return_value = 0
        self.assertEqual(app.status_snapshot()["main"], "Browser process exited (code 0)")

    def test_web_server_serves_ui_and_four_slots(self):
        manager.RequestHandler.manager = manager.Manager()
        manager.RequestHandler.access_token = None
        server = manager.ThreadingHTTPServer(("127.0.0.1", 0), manager.RequestHandler)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            port = server.server_address[1]
            with urlopen(f"http://127.0.0.1:{port}/api/config") as response:
                payload = response.read().decode("utf-8")
            with urlopen(f"http://127.0.0.1:{port}/api/status") as response:
                status = json.loads(response.read().decode("utf-8"))
            with urlopen(f"http://127.0.0.1:{port}/") as response:
                page = response.read().decode("utf-8")
            with urlopen(f"http://127.0.0.1:{port}/styles.css") as response:
                stylesheet = response.read().decode("utf-8")
            with urlopen(f"http://127.0.0.1:{port}/locales/pt-BR.json") as response:
                locale = json.loads(response.read().decode("utf-8"))
                self.assertEqual(response.headers.get_content_type(), "application/json")
            with urlopen(f"http://127.0.0.1:{port}/locales/index.json") as response:
                locale_names = json.loads(response.read().decode("utf-8"))
            with urlopen(f"http://127.0.0.1:{port}/assets/pokeidle/logo-bola-180.png") as response:
                logo = response.read()
            self.assertIn('"main"', payload)
            self.assertIn('"farm-3"', payload)
            self.assertIn("PokeIdle Farm Manager", page)
            self.assertIn("id=\"about-dialog\"", page)
            self.assertEqual(status["version"], manager.APP_VERSION)
            self.assertEqual(status["data_directory"], str(manager.APP_DIR))
            self.assertIn("PokeIdle Barlow", stylesheet)
            self.assertEqual(locale["language.label"], "Idioma")
            self.assertEqual(locale_names["es"], "Español")
            self.assertGreater(len(logo), 1_000)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)


if __name__ == "__main__":
    unittest.main()
