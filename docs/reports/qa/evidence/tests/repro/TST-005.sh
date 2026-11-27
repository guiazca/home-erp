#!/usr/bin/env bash
# No test fails when /reports/balances counts cancelled movements.
# Prerequisites: ./_setup.sh
exec "$(dirname "$0")/_survives.sh" M07
