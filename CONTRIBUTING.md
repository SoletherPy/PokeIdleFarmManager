# Contributing

Thank you for improving PokeIdle Farm Manager.

## Ground rules

- Keep the project a browser-profile manager. Do not add gameplay control, game API calls, credential extraction, cookie inspection, or features that evade game controls.
- Keep English as the canonical source language for user-interface text and documentation.
- Community translations are welcome. Brazilian Portuguese (`pt-BR`) and Spanish (`es`) are the first requested locales; other languages are welcome too.
- Preserve support for Windows, macOS, and Linux when changing browser launch behavior.
- Do not commit local configuration, browser profiles, access tokens, or personal game data.

## Development workflow

1. Create a focused branch and describe the user-facing change in its pull request.
2. Run `python -m unittest discover -s tests` and manually check the Web UI.
3. Update the README and relevant `wiki/` page when setup or behaviour changes.
4. Keep changes dependency-free unless a new dependency is clearly justified and documented.

## Translations

The Web UI uses English as its canonical source and dependency-free JSON bundles in `web/locales/`. See [LOCALIZATION.md](LOCALIZATION.md) for the full contribution workflow.

- Keep each locale's keys identical to `web/locales/en.json`; update every maintained translation when English source strings change. Register new locales in `web/locales/index.json` without changing application code.
- Translate interface text in the locale files, not directly in JavaScript or in a duplicate application.
- Keep technical identifiers, command-line options, file paths, URLs, and code unchanged.
- Validate JSON and run `python -m unittest discover -s tests` before submitting a translation pull request.
