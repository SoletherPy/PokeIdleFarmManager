#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"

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
    printf '%s\n' "Updating PokeIdle Farm Manager..."
    GIT_TERMINAL_PROMPT=0 git merge --ff-only --quiet origin/main >/dev/null 2>&1 || return
  fi
}

update_from_official_repository
exec python3 pokeidle_farm_manager.py "$@"
