#!/usr/bin/env bash
# usage: run.sh <git ref> <label>   runs both proxy configurations of that ref in real nginx containers
SP=$SP; D=$SP/agents/coord/xsec007; REF=$1; L=$2
cd <repo>
if [ "$REF" = WORKTREE ]; then cp $SP/wt-sec001/deploy/nginx.conf $D/conf/product.conf; cp $SP/wt-sec001/deploy/mitigations/sec-001-0.3.0/nginx.conf $D/conf/containment.conf
else git show $REF:deploy/nginx.conf > $D/conf/product.conf; git show $REF:deploy/mitigations/sec-001-0.3.0/nginx.conf > $D/conf/containment.conf; fi
chmod 644 $D/conf/*.conf
docker network create home-erp-qa-xfix-net >/dev/null
docker run -d --name home-erp-qa-xfix-api --network home-erp-qa-xfix-net --network-alias api -v $D/stub.cjs:/stub.cjs:ro --entrypoint node home-erp-local-qafix:api-fix1-arm64 /stub.cjs >/dev/null
port=18531
for pair in product:home-erp-local-qafix:web-fix1-arm64 containment:home-erp-local-qa:web-0.3.0; do
  name=${pair%%:*}; image=${pair#*:}
  docker run -d --name home-erp-qa-xfix-web --network home-erp-qa-xfix-net -p 127.0.0.1:$port:8080 -v $D/conf/$name.conf:/etc/nginx/conf.d/default.conf:ro $image >/dev/null
  curl -fsS --retry 30 --retry-delay 1 --retry-all-errors -m 3 http://127.0.0.1:$port/healthz >/dev/null 2>&1
  echo "== $L | $name configuration in $image | $(docker exec home-erp-qa-xfix-web nginx -v 2>&1) | nginx -t: $(docker exec home-erp-qa-xfix-web nginx -t 2>&1 | tail -1)"
  node $D/cases.mjs $port
  docker rm -f home-erp-qa-xfix-web >/dev/null
done
docker rm -f home-erp-qa-xfix-api >/dev/null; docker network rm home-erp-qa-xfix-net >/dev/null
echo "cleanup: containers=[$(docker ps -a --format '{{.Names}}' | grep xfix | tr '\n' ' ')] networks=[$(docker network ls --format '{{.Name}}' | grep xfix | tr '\n' ' ')]"
