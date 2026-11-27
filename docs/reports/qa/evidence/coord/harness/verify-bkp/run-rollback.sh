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
  for k in 1 2; do step 5 $ver bkp010-rollback-$k node coord-bkp010-rollback.mjs 5 $ver; done
done
echo; echo "final: containers=[$(docker ps -a --format '{{.Names}}' | grep testqaxb5 | tr '\n' ' ')] volumes=[$(docker volume ls -q | grep testqaxb5 | tr '\n' ' ')] networks=[$(docker network ls --format '{{.Name}}' | grep testqaxb5 | tr '\n' ' ')]"
