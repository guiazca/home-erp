#!/usr/bin/env bash
SP=$SP
set -u
cd <repo>
for pair in fix1:fix/sec-001-body-parser fix2:fix/sec-001-throttle-persistence; do
  n=${pair%%:*}; ref=${pair#*:}; sha=$(git rev-parse --short $ref); d=$SP/rebuild/$n-$sha
  mkdir -p $d && git archive $ref | tar -x -C $d
  for arch in arm64 amd64; do
    t=home-erp-local-qafix:web-$n-$arch
    docker image inspect $t-pre-xsec007 >/dev/null 2>&1 || docker tag $t $t-pre-xsec007
    if (cd $d && docker build --platform linux/$arch -f deploy/Dockerfile.web -t $t . > $SP/agents/coord/xsec007/build-$n-$arch.log 2>&1); then
      rule=$(docker run --rm --platform linux/$arch --entrypoint grep $t -c 'http_content_encoding != ""' /etc/nginx/conf.d/default.conf)
      echo "$n $arch from $sha: built | platform=$(docker image inspect -f '{{.Os}}/{{.Architecture}}' $t) | new rule lines in image=$rule"
    else echo "$n $arch from $sha: BUILD FAILED"; tail -15 $SP/agents/coord/xsec007/build-$n-$arch.log; fi
  done
done
