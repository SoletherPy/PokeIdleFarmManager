# PokeIdle Farm Manager

[![CI](https://github.com/SoletherPy/PokeIdleFarmManager/actions/workflows/ci.yml/badge.svg)](https://github.com/SoletherPy/PokeIdleFarmManager/actions/workflows/ci.yml)

A local Web UI that opens four isolated browser sessions: one **Main** account and three **Farm** accounts. Each session receives its own browser-profile directory, keeping logins, cookies, local storage, and extensions separate.

Current version: **0.1.0**. See [CHANGELOG.md](CHANGELOG.md) for release notes.

## Highlights

- Four fixed account slots: Main, Farm 1, Farm 2, and Farm 3
- Browser support for Google Chrome, Microsoft Edge, Brave, Chromium, and Firefox
- Windows, macOS, and Linux support
- Responsive local Web UI; no third-party Python packages required
- English, Brazilian Portuguese, and Spanish interface languages
- Configurable host and port, plus optional LAN access protection
- Local-only configuration and profile storage
- About/help details and a settings reset that preserves browser profiles

## Dashboard preview

![PokeIdle Farm Manager dashboard showing launch settings and four isolated account profiles](docs/images/dashboard-preview.png)

## Requirements

- Python 3.10 or newer
- Google Chrome, Microsoft Edge, Brave, Chromium, or Mozilla Firefox
- Git, optional but required for automatic updates

## Install and run

### Clone from GitHub (recommended)

Cloning the official repository enables automatic updates:

```bash
git clone https://github.com/SoletherPy/PokeIdleFarmManager.git
cd PokeIdleFarmManager
```

Start the manager with the option that matches your platform:

```bat
:: Windows Command Prompt
py pokeidle_farm_manager.py
```

```bash
# macOS or Linux
python3 pokeidle_farm_manager.py
```

On Windows, you can also double-click `Launch_Manager.bat`. On macOS and Linux, make the launcher executable once and start it:

```bash
chmod +x launch_manager.sh
./launch_manager.sh
```

### Download a ZIP

[Download the latest source ZIP](https://github.com/SoletherPy/PokeIdleFarmManager/archive/refs/heads/main.zip), extract it, and run the same platform command above from the extracted folder. ZIP downloads work normally but do not receive automatic updates.

### First-time setup

1. Open the dashboard at [http://localhost:8765](http://localhost:8765).
2. Enter the official game URL.
3. Select a browser and use **Auto-detect**, or enter the browser executable path manually.
4. Select **Save settings**.
5. Launch each account profile and sign in separately in its browser window.
6. Install and configure any permitted extension separately in each browser profile.

## Automatic updates

When the bundled Windows or macOS/Linux launcher runs from a clean Git clone of the official repository, it checks `origin/main` at startup and installs available updates with a fast-forward merge.

The check runs only when Git is installed, the remote is exactly `https://github.com/SoletherPy/PokeIdleFarmManager.git`, and there are no local changes. It is skipped safely when offline, when Git is unavailable, or when the project folder has been edited. Running `python pokeidle_farm_manager.py` directly never updates files.

To skip the check for one launch:

```bat
:: Windows Command Prompt
set POKEIDLE_MANAGER_SKIP_UPDATE=1
Launch_Manager.bat
```

```powershell
# Windows PowerShell
$env:POKEIDLE_MANAGER_SKIP_UPDATE = "1"
.\Launch_Manager.bat
```

```bash
POKEIDLE_MANAGER_SKIP_UPDATE=1 ./launch_manager.sh
```

## Command-line options

```text
--host HOST           Bind to a specific interface (default: 127.0.0.1)
--port PORT           Choose a port (default: 8765)
--listen              Bind to all network interfaces (0.0.0.0)
--access-token TOKEN  Protect the Web UI/API when sharing it on a network
--no-browser          Do not open the Web UI automatically
```

### Access from a trusted local network

Use `--listen` only on a trusted local network. An access token is technically optional, but strongly recommended because anyone who can open the dashboard can ask the computer to launch a browser profile.

```bash
python pokeidle_farm_manager.py --listen --port 9020 --access-token choose-a-long-random-token
```

The terminal prints the complete address, including the token. Treat it as private: do not share it, include it in screenshots, or leave it in browser history on a shared device. Never expose the manager directly to the public internet. See [SECURITY.md](SECURITY.md) for more detail.

## Browser profiles and extensions

| Browser | Isolated session method |
| --- | --- |
| Chrome, Edge, Brave, Chromium | Separate native user-data directory per account |
| Firefox | Separate native profile directory per account |

Auto-detect checks only the browser selected in the Web UI; if it is not found, enter the executable path manually or select a different installed browser. Account status reports the most recent browser process launched by the manager and never reads profile data, cookies, or credentials.

Each profile requires its own manual sign-in. Any permitted extension must be installed and configured separately inside every profile; extensions and logins are intentionally never copied between accounts.

## Local data

Settings and profiles stay on the computer:

- Windows: `%APPDATA%\PokeIdleFarmManager\`
- macOS: `~/Library/Application Support/PokeIdleFarmManager/`
- Linux: `~/.config/PokeIdleFarmManager/` (or `$XDG_CONFIG_HOME`)

Do not remove a profile folder if you want to retain that account's browser session.
The dashboard's **Reset settings** action clears only the saved game URL, browser choice, and account names after confirmation; it never deletes browser profiles.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Port 8765 is already in use | Start with another port, for example `python pokeidle_farm_manager.py --port 8766`. |
| Auto-detect cannot find a browser | Select the correct browser in the dashboard and enter its executable path manually. |
| The launcher does not update | Automatic updates require a clean Git clone with the official remote. ZIP downloads, missing Git, and no network connection safely skip the check. |
| Local changes prevent updates | Run `git status`, then commit your own work or use Git's stash workflow before starting the launcher again. Do not delete browser profiles to resolve an update problem. |
| A browser process exited | The status reflects only the most recent browser process launched by the manager. Open the profile folder or launch it again if needed. |

## Help and community

- Report bugs or propose features through [GitHub Issues](https://github.com/SoletherPy/PokeIdleFarmManager/issues). Do not post passwords, cookies, tokens, profile folders, or personal data.
- Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- Help translate the project through [LOCALIZATION.md](LOCALIZATION.md). Brazilian Portuguese (`pt-BR`), Spanish (`es`), and additional locales are welcome.
- Browse the setup and safety pages in the [project Wiki](https://github.com/SoletherPy/PokeIdleFarmManager/wiki); source Markdown is kept in [wiki/](wiki/).
- Report security concerns privately as described in [SECURITY.md](SECURITY.md).

## Development

No dependencies are needed. Run a basic check with:

```bash
python -m unittest discover -s tests
python pokeidle_farm_manager.py --version
```

Continuous integration runs the automated checks on Windows, macOS, and Linux. Community reports from those platforms are welcome.

## License

Released under the [MIT License](LICENSE).
