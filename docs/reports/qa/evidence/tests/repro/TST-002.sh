#!/usr/bin/env bash
# No test fails when the ledger accepts a one-cent imbalance.
# Prerequisites: ./_setup.sh
exec "$(dirname "$0")/_survives.sh" M01
