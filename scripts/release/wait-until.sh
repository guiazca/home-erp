#!/usr/bin/env bash
# Holds the last step of a release until a set moment, so that it comes out on time
# although testing and building take about 20 minutes. Empty or past: does not wait.
#
#   scripts/release/wait-until.sh <AAAA-MM-DDTHH:MM:SSZ | "">
set -euo pipefail

at="${1-}"
[[ -n "$at" ]] || { echo "Sem hora marcada."; exit 0; }
if [[ ! "$at" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || ! target="$(date -u -d "$at" +%s)"; then
  echo "Hora inválida: «$at». Use AAAA-MM-DDTHH:MM:SSZ (UTC)." >&2
  exit 1
fi
left=$((target - $(date +%s)))
if ((left <= 0)); then
  echo "A hora marcada ($at) já passou."
  exit 0
fi
# A GitHub job ends after six hours: a far date is a mistake, not a wait.
if ((left > 4 * 3600)); then
  echo "Faltam mais de 4 horas para $at. Crie a tag mais perto da hora." >&2
  exit 1
fi
echo "À espera de $at ($left s)."
sleep "$left"
