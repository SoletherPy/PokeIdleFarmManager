#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
exec python3 pokeidle_farm_manager.py "$@"
