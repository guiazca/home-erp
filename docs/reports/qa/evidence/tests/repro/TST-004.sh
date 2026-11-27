#!/usr/bin/env bash
# No test fails when the ledger stops filtering accounts/categories by household.
# Prerequisites: ./_setup.sh
exec "$(dirname "$0")/_survives.sh" M08 M09
