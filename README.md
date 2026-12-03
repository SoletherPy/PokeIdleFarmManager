# PokeIdle Farm Manager

A local Web UI that opens four isolated browser sessions: one **Main** account and three **Farm** accounts. Each session receives its own browser-profile directory, keeping logins, cookies, local storage, and extensions separate.

Current version: **0.1.0**. See [CHANGELOG.md](CHANGELOG.md) for release notes.

## Highlights

- Four fixed account slots: Main, Farm 1, Farm 2, and Farm 3
- Browser support for Google Chrome, Microsoft Edge, Brave, Chromium, and Firefox
- Windows, macOS, and Linux support
- Responsive local Web UI; no third-party Python packages required
- Configurable host and port, plus optional LAN access protection
- Local-only configuration and profile storage

## Dashboard preview

![PokeIdle Farm Manager dashboard showing launch settings and four isolated account profiles](docs/images/dashboard-preview.png)

## Requirements

- Python 3.10 or newer
- Google Chrome, Microsoft Edge, Brave, Chromium, or Mozilla Firefox
- Git, optional but required for automatic updates

## Install and run

Clone the official repository to receive automatic updates:

```bash
git clone https://github.com/SoletherPy/PokeIdleFarmManager.git
cd PokeIdleFarmManager
```

Then start the manager:

```bash
python pokeidle_farm_manager.py
```

On Windows, you can also double-click `Launch_Manager.bat`. On macOS and Linux, make the launcher executable once and start it:

```bash
chmod +x launch_manager.sh
./launch_manager.sh
```

The app opens at [http://localhost:8765](http://localhost:8765). Select a supported browser executable, enter the official game URL, and save. Then launch each account and sign in manually.

## Automatic updates

When the bundled Windows or macOS/Linux launcher runs from a clean Git clone of the official repository, it checks `origin/main` at startup and installs available updates with a fast-forward merge.

The check runs only when Git is installed, the remote is exactly `https://github.com/SoletherPy/PokeIdleFarmManager.git`, and there are no local changes. It is skipped safely when offline, when Git is unavailable, or when the project folder has been edited. Running `python pokeidle_farm_manager.py` directly never updates files.

To skip the check for one launch:

```bat
set POKEIDLE_MANAGER_SKIP_UPDATE=1
Launch_Manager.bat
```

```bash
POKEIDLE_MANAGER_SKIP_UPDATE=1 ./launch_manager.sh
```

## Command-line options

```text
--host HOST           Bind to a specific interface (default: 127.0.0.1)
--port PORT           Choose a port (default: 8765)
--listen              Bind to all network interfaces (0.0.0.0)
--access-token TOKEN  Require a token for the Web UI and API
--no-browser          Do not open a tab automatically
```

Example: host the UI on port 9020 for another device on your local network:

```bash
python pokeidle_farm_manager.py --listen --port 9020 --access-token choose-a-long-random-token
```

The terminal prints the complete address to open. Keep the token private: it grants access to launch browser sessions on that computer.

## Browser notes

Chrome, Edge, Brave, and Chromium use their native separate user-data directories. Firefox uses its native separate profile directory. Auto-detect checks only the browser selected in the Web UI; if it is not found, enter the executable path manually or select a different installed browser. Account status reports the most recent browser process launched by the manager and never reads profile data, cookies, or credentials. Install any permitted official game extension manually in every profile; extensions and logins are intentionally never copied between accounts.

## Local data

Settings and profiles stay on the computer:

- Windows: `%APPDATA%\\PokeIdleFarmManager\\`
- macOS: `~/Library/Application Support/PokeIdleFarmManager/`
- Linux: `~/.config/PokeIdleFarmManager/` (or `$XDG_CONFIG_HOME`)

Do not remove a profile folder if you want to retain that account's browser session.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Port 8765 is already in use | Start with another port, for example `python pokeidle_farm_manager.py --port 8766`. |
| Auto-detect cannot find a browser | Select the correct browser in the dashboard and enter its executable path manually. |
| The launcher does not update | Automatic updates require a clean Git clone with the official remote. Local edits, a ZIP download, missing Git, or no network connection safely skip the check. |
| A browser process exited | The status reflects only the most recent browser process launched by the manager. Open the profile folder or launch it again if needed. |

## Development

No dependencies are needed. Run a basic check with:

```bash
python -m unittest discover -s tests
python pokeidle_farm_manager.py --version
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [LOCALIZATION.md](LOCALIZATION.md), [SECURITY.md](SECURITY.md), [NOTICE.md](NOTICE.md), and the source pages under [`wiki/`](wiki/).

## License

Released under the [MIT License](LICENSE).
