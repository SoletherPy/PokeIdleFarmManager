# PokeIdle Farm Manager

[![CI](https://github.com/SoletherPy/PokeIdleFarmManager/actions/workflows/ci.yml/badge.svg)](https://github.com/SoletherPy/PokeIdleFarmManager/actions/workflows/ci.yml)

A multi-account Electron desktop client for PokeIdle. It embeds four isolated sessions (**Main**, **Farm 1**, **Farm 2**, and **Farm 3**) inside one native window using separate persistent Chromium storage partitions, and includes the built-in passive **Route Scout**.

Current version: **0.2.0-dev** (latest tagged release: **0.1.0**). See [CHANGELOG.md](CHANGELOG.md) for release notes.

## Highlights

- Four fixed account slots: Main, Farm 1, Farm 2, and Farm 3 with 100% isolated cookies, storage, and logins
- Single-window embedded Electron desktop client with instant tabs, **2x2 Grid** mode, per-slot **Hibernate** (0 MB renderer RAM when idle), Farm FPS cap, and live RAM monitor
- Built-in passive **Route Scout** (route rewards, combat estimates, Shiny and Shard rates, and Bounty Board comparisons) — local calculations, zero gameplay automation
- Shared Chromium process for all four account sessions
- Windows, macOS, and Linux support
- English, Brazilian Portuguese, and Spanish interface languages
- Local-only settings and account-partition data with safe settings reset

## Dashboard preview

![PokeIdle Farm Manager dashboard with Route Scout open beside account cards, showing live session statuses and route rankings](docs/images/dashboard-preview.png)

## Requirements

- Prebuilt Windows, macOS, and Linux releases: no Node.js or Git required
- Build from source: Node.js 22 or newer (with `npm`)
- Windows and Linux releases update through GitHub Releases; macOS packages need manual updates

## Install

### Windows installer

Download the latest Windows setup executable from [GitHub Releases](https://github.com/SoletherPy/PokeIdleFarmManager/releases) and run it. The installer creates Start Menu and desktop shortcuts; updates are handled by the app itself. The first installer will be available with the next tagged release.
The installer is currently unsigned, so Windows may show a SmartScreen warning.

### macOS

Download the `.dmg` for Intel (`x64`) or Apple Silicon (`arm64`) from [GitHub Releases](https://github.com/SoletherPy/PokeIdleFarmManager/releases), open it, and move the app to Applications. These builds are unsigned; macOS may require you to allow the app in Privacy & Security. Updates must be downloaded and installed manually.

### Linux

Download the x64 `.AppImage` from [GitHub Releases](https://github.com/SoletherPy/PokeIdleFarmManager/releases), make it executable, then run it. The AppImage checks for updates automatically.

### Run from source

For development, clone the source repository:

```bash
git clone https://github.com/SoletherPy/PokeIdleFarmManager.git
cd PokeIdleFarmManager
```

```bash
npm install
npm start
```

The `Launch_Client.bat` and `launch_client.sh` scripts are optional source-checkout launchers; they are not required for the installed Windows app.

Inside the desktop client:
- Switch instantly between **Dashboard**, **Main**, **Farm 1–3**, **2x2 Grid**, and **Settings**.
- Click **Hibernate** on any idle slot (or **Hibernate Farms**) to unload its renderer and free RAM while preserving its saved login on disk.
- Click **Route Scout** to open its dockable route rankings and Bounty Board for any active account.

## Automatic updates

Installed Windows and Linux AppImage releases check GitHub Releases on startup, download updates in the background, and install them when the app exits. macOS packages are unsigned and require manual updates. Releases are published together when a matching `v*` version tag is pushed.

## Account sessions

Each account has a separate persistent Chromium partition, so cookies, logins, and local storage are isolated. Sign in to each account separately. Do not copy credentials or session data between accounts.

## Local data

Settings and account session data stay on the computer:

- Windows: `%APPDATA%\PokeIdleFarmManager\`
- macOS: `~/Library/Application Support/PokeIdleFarmManager/`
- Linux: `~/.config/PokeIdleFarmManager/` (or `$XDG_CONFIG_HOME`)

Do not remove the application's data folder if you want to retain account sessions. **Reset settings** does not delete login partitions.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Node.js is missing | Node.js is only required to run from source or build the app; use the Windows installer for normal use. |
| Electron does not install while developing | Check your network connection and run `npm install` in the project folder. |
| The installed app does not update | Windows and Linux updates are published with tagged releases; check the app's network access and the latest GitHub release. Linux updates require launching the distributed AppImage. macOS updates are manual. |

## Help and community

- Report bugs or propose features through [GitHub Issues](https://github.com/SoletherPy/PokeIdleFarmManager/issues). Do not post passwords, cookies, session data, or personal data.
- Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- Help translate the project through [LOCALIZATION.md](LOCALIZATION.md). Brazilian Portuguese (`pt-BR`), Spanish (`es`), and additional locales are welcome.
- Browse the setup and safety pages in the [project Wiki](https://github.com/SoletherPy/PokeIdleFarmManager/wiki); source Markdown is kept in [wiki/](wiki/).
- Report security concerns privately as described in [SECURITY.md](SECURITY.md).

## Development

Run the automated tests:

```bash
npm test
```

Build a package locally on its target platform:

```bash
npm run dist:win
npm run dist:linux
npm run dist:mac
```

macOS builds are unsigned until a Developer ID certificate is available. See [docs/Release.md](docs/Release.md). Continuous integration runs the automated checks on Windows, macOS, and Linux.

## License

Released under the [MIT License](LICENSE).
