#!/usr/bin/env bash
# usage: run-one-repro.sh CON-015  (fresh database + own API on 3348)
cd "$(dirname "$0")/.."
node harness/run-repros.mjs 3348 "$1"
