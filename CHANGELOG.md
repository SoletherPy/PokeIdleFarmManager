# Changelog

All notable changes to PokeIdle Farm Manager are documented in this file.

## [Unreleased]

## [0.2.0] - 2026-12-08

### Added

- Windows NSIS, Linux AppImage, and unsigned macOS DMG/ZIP releases; Windows and Linux builds use integrated GitHub Releases auto-updates.
- Embedded multi-account Electron desktop client (`electron/`, `Launch_Client.bat`, `launch_client.sh`, `npm start`) hosting all four account views inside a single window via isolated storage partitions (`persist:pokeidle-main`, `farm-1..3`) with a single shared Chromium GPU/network process.
- Memory and GPU optimization controls in the desktop client: instant single-tab view switching, optional 2x2 Grid view with configurable Farm FPS cap, per-slot Hibernate (frees renderer RAM while preserving saved logins), Low-RAM background throttling, and live per-slot RAM monitoring.
- Independent built-in **Route Scout** and **Bounty Board** in the desktop client (`electron/scout/`), estimating route rewards, combat pacing, and bounty targets locally without gameplay automation.
- English, Brazilian Portuguese (`pt-BR`), and Spanish (`es`) localization bundles for the embedded desktop client UI, plus automated Node/Electron unit and smoke tests in CI.

## [0.1.0] - 2026-12-03

### Added

- Local Web UI for one Main account and three isolated Farm account browser profiles.
- Support for Chrome, Edge, Brave, Chromium, and Firefox on Windows, macOS, and Linux.
- Configurable local host and port, optional LAN listening, and optional access-token protection.
- Browser process status, safe launcher updates, clearer browser detection feedback, and friendly busy-port recovery guidance.
- About/Help details, keyboard-visible focus styles, and a confirmed settings reset that preserves browser profiles.
- English, Brazilian Portuguese, and Spanish Web UI localization with a dependency-free locale structure.
- Officially supplied dashboard visual assets, public documentation, community contribution templates, and GitHub Actions checks.

### Changed

- Refined mobile dashboard layout for touch targets and narrow screens.
- Expanded installation, setup, security, update, troubleshooting, support, and translation documentation.
