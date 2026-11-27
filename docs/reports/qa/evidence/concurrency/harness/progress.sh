#!/usr/bin/env bash
# One-line progress of the long stages.
cd "$(dirname "$0")/.."
echo "$(date +%T) load=$(uptime | sed 's/.*load averages: //' | cut -d' ' -f1) kill9=$(grep -c '^{' evidence/kill9-seed424242.jsonl) stages=$(grep -E '^== |exit' evidence/after-kill-stages.txt | tr '\n' ' ')"
