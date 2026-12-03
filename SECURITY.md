# Security policy

## Supported versions

Security fixes are applied to the latest version on the default branch.

## Reporting a vulnerability

Please do not post security vulnerabilities in public issues. Contact the repository maintainer privately with a concise description, reproduction steps, and impact. Allow a reasonable time for a fix before public disclosure.

## Network safety

The server binds to `127.0.0.1` by default. `--listen` exposes launch controls to the local network; use it only with a strong `--access-token` and a trusted network. Never expose this local tool directly to the public internet.
