#!/usr/bin/env bash
V=$SP/agents/coord/verify-bkp
cd $V
X=$V
step(){ # <n> <ver> <label> <command...>
  local n=$1 ver=$2 label=$3; shift 3
  echo; echo "################ $label | $ver | $(date '+%H:%M:%S') | load:$(uptime | sed -E 's/.*load averages?://')"
  if ! $X/harness/fresh.sh $n $ver; then echo "STACK DID NOT START"; return; fi
  "$@" 2>&1 | tee evidence/$label-$ver.txt; echo "exit=${PIPESTATUS[0]}"
  $X/harness/teardown.sh $n $ver 2>&1 | tail -2
}
for ver in 0.3.0 0.4.0-alpha.0; do
  step 5 $ver bkp001 bash -c "node harness/seed.mjs 5 $ver 100000 && node repro/XBKP-bkp001.mjs 5 $ver 5 10 20261126"
  step 5 $ver bkp003-006-delete node repro/XBKP-bkp003-006.mjs 5 $ver delete
  step 5 $ver bkp010-coord node coord-bkp010.mjs 5 $ver
done
step 5 0.4.0-alpha.0 bkp007-010-011 node repro/XBKP-bkp007-010-011.mjs 5 0.4.0-alpha.0 3
step 5 0.3.0 bkp007-010-011 node repro/XBKP-bkp007-010-011.mjs 5 0.3.0 2
echo; echo "final: containers=[$(docker ps -a --format '{{.Names}}' | grep testqaxb5 | tr '\n' ' ')] volumes=[$(docker volume ls -q | grep testqaxb5 | tr '\n' ' ')] networks=[$(docker network ls --format '{{.Name}}' | grep testqaxb5 | tr '\n' ' ')]"
