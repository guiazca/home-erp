#!/usr/bin/env bash
# QA-001: read-only resource snapshot. It never stops or removes anything.
# usage: resources.sh <label>   (appends to agents/coord/resources.log and prints)
SP="${SP:?set SP to a scratch folder}"
LOG="$SP/agents/coord/resources.log"
mine='^home-erp-(qa|testqa|testupg)'
{
  echo "=== $(date '+%d/%m/%Y %H:%M:%S') | ${1:-snapshot}"
  df -g /System/Volumes/Data | awk 'NR==2{print "disk: "$4" GiB free ("$5" used)"}'
  echo "memory: $(memory_pressure 2>/dev/null | awk -F': ' '/free percentage/{print $2}') free | $(sysctl -n vm.swapusage | sed -E 's/ *\(encrypted\)//')"
  echo "load:$(uptime | sed -E 's/.*load averages?://')"
  echo "containers: $(docker ps -aq | wc -l | tr -d ' ') total, $(docker ps -a --format '{{.Names}}' | grep -cE "$mine") of the audit"
  echo "volumes: $(docker volume ls -q | grep -cE "$mine") named of the audit, $(docker volume ls -q | grep -cE '^[0-9a-f]{64}$') anonymous ($(docker volume ls -qf dangling=true | wc -l | tr -d ' ') dangling)"
  echo "networks of the audit: $(docker network ls --format '{{.Name}}' | grep -cE "$mine")"
  echo "protected: $(docker ps -a --filter name='^home-erp-postgres$' --format '{{.Names}} {{.Status}}') | volume $(docker volume ls -q | grep -x home-erp-postgres-data || echo MISSING)"
  echo "processes: api=$(pgrep -f 'node dist/main.js' | wc -l | tr -d ' ') headless-chrome=$(ps -axo command | grep -c '^/Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless') vite=$(pgrep -f 'vite.js' | wc -l | tr -d ' ')"
  echo "temp: scratchpad $(du -sh "$SP" 2>/dev/null | cut -f1) | data/qa-001-raw $(du -sh data/qa-001-raw 2>/dev/null | cut -f1)"
} | tee -a "$LOG"
