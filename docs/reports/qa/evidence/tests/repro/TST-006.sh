#!/usr/bin/env bash
# Boundary rules without a test: rounding tie, tolerance last day, bank id in preview, claim.
# Prerequisites: ./_setup.sh
exec "$(dirname "$0")/_survives.sh" M03 M43 M21 M24
