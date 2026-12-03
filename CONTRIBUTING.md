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

We want the manager to be usable in multiple languages without making the English source harder to maintain.

- Open an issue first if the language is not already listed, so maintainers can agree on a locale code and reviewer.
- Use `pt-BR` for Brazilian Portuguese and `es` for Spanish.
- Translate user-facing labels, help text, validation messages, and documentation accurately; do not translate technical identifiers, command-line options, file paths, URLs, or code blocks.
- Keep the original English text in a pull request so reviewers can compare context.
- Do not add a one-off translated string directly to application code. When the localization structure is introduced, add strings through that structure so all languages remain consistent.

The current UI is English-only while the localization structure is being planned. Contributions that establish a small, dependency-free translation system are especially welcome.
