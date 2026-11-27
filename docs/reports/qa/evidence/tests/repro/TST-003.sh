#!/usr/bin/env bash
# No automated test executes the SessionGuard (read-only enforcement).
# Prerequisites: ./_setup.sh
exec "$(dirname "$0")/_survives.sh" M13
