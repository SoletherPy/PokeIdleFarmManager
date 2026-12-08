#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"

install_dependencies=0

update_from_official_repository() {
  expected_origin="https://github.com/SoletherPy/PokeIdleFarmManager.git"

  [ "${POKEIDLE_MANAGER_SKIP_UPDATE:-}" = "1" ] && return
  command -v git >/dev/null 2>&1 || return
  [ "$(git rev-parse --is-inside-work-tree 2>/dev/null || true)" = "true" ] || return
  [ "$(git config --get remote.origin.url 2>/dev/null || true)" = "$expected_origin" ] || return
  [ -z "$(git status --porcelain 2>/dev/null || true)" ] || return

  GIT_TERMINAL_PROMPT=0 git fetch --quiet origin main >/dev/null 2>&1 || return
  git merge-base --is-ancestor HEAD origin/main >/dev/null 2>&1 || return
  if ! git diff --quiet HEAD origin/main >/dev/null 2>&1; then
    package_files_changed=0
    if ! git diff --quiet HEAD origin/main -- package.json package-lock.json >/dev/null 2>&1; then
      package_files_changed=1
    fi
    printf '%s\n' "Updating PokeIdle Farm Manager..."
    GIT_TERMINAL_PROMPT=0 git merge --ff-only --quiet origin/main >/dev/null 2>&1 || return
    if [ "$package_files_changed" = "1" ]; then
      install_dependencies=1
    fi
  fi
}

update_from_official_repository

if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' "Node.js is required to run the embedded PokeIdle desktop client." >&2
  printf '%s\n' "Install Node.js LTS from https://nodejs.org/." >&2
  exit 1
fi

if [ ! -d "node_modules/electron" ] || [ "$install_dependencies" = "1" ]; then
  printf '%s\n' "Installing desktop client dependencies..."
  npm install --no-audit --no-fund
fi

unset ELECTRON_RUN_AS_NODE
exec npm start -- "$@"
