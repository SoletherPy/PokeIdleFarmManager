# Contributing

Thank you for improving PokeIdle Field Station.

## Ground rules

- Keep English as the canonical source language for user-interface text and documentation.
- Community translations are welcome. Brazilian Portuguese (`pt-BR`) and Spanish (`es`) are the first requested locales; other languages are welcome too.
- Preserve support for Windows, macOS, and Linux when changing client startup behavior.
- Do not commit local configuration, account session data, or personal game data.

## Development workflow

1. Create a focused branch and describe the user-facing change in its pull request.
2. Run `npm test` and manually check the Electron client.
3. Update the README and relevant `wiki/` page when setup or behaviour changes.
4. Keep changes dependency-free unless a new dependency is clearly justified and documented.

## Translations

The Electron UI uses English as its canonical source with locale bundles in `electron/ui/locales/`. See [LOCALIZATION.md](LOCALIZATION.md) for the full contribution workflow.

- Keep each locale's keys identical to `electron/ui/locales/en.json`; update every maintained translation when English source strings change.
- Translate interface text in the locale files, not directly in JavaScript or in a duplicate application.
- Keep technical identifiers, command-line options, file paths, URLs, and code unchanged.
- Validate JSON and run `npm test` before submitting a translation pull request.
