#!/usr/bin/env bash
# usage: teardown.sh <n> <ver>. Removes ONLY project home-erp-testqaxb<n>, after proving ownership by name AND compose label.
set -euo pipefail
X="$(cd "$(dirname "$0")/.." && pwd)"; n="$1"; ver="$2"; P="home-erp-testqaxb$n"
[[ "$n" =~ ^[0-9]$ ]] || exit 2
echo "== ownership check for $P"
ids="$(docker ps -aq --filter "label=com.docker.compose.project=$P")"
for id in $ids; do
  line="$(docker inspect -f '{{.Name}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")"
  echo "  container $line"
  [[ "$line" == "/$P-"*"|$P|$X/stacks/$P/deploy" || "$line" == "/$P-"*"|$P|"*"/agents/xbackup/stacks/$P/deploy" ]] || { echo "REFUSING: not provably mine" >&2; exit 3; }
done
for v in $(docker volume ls -q --filter "label=com.docker.compose.project=$P"); do
  echo "  volume $(docker volume inspect -f '{{.Name}}|{{index .Labels "com.docker.compose.project"}}' "$v")"; [[ "$v" == "$P-"* ]] || { echo REFUSING >&2; exit 3; }
done
for net in $(docker network ls --filter "label=com.docker.compose.project=$P" --format '{{.Name}}'); do
  echo "  network $(docker network inspect -f '{{.Name}}|{{index .Labels "com.docker.compose.project"}}' "$net")"; [[ "$net" == "${P}_"* ]] || { echo REFUSING >&2; exit 3; }
done
"$X/harness/stack.sh" "$n" "$ver" dc down -v --remove-orphans 2>&1 | sed 's/^/  /'
echo "== after teardown of $P"
echo "  containers: $(docker ps -a --format '{{.Names}}' | grep -c "^$P-" || true)  volumes: $(docker volume ls -q | grep -c "^$P-" || true)  networks: $(docker network ls --format '{{.Name}}' | grep -c "^${P}_" || true)"
