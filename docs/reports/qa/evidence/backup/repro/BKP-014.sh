#!/usr/bin/env bash
# BKP-014: without HOME_ERP_VERSION the audited compose file resolves to the 0.2.0 images.
# usage: BKP-014.sh [base url, unused: only the Compose configuration is resolved; nothing is started or pulled]
# exit 1 = defect present, 0 = absent
set -euo pipefail
A="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
set +u; . "$A/harness/stack.sh" home-erp-testqa 18080; set -u
cd "$A/src-head"
unset HOME_ERP_VERSION HOME_ERP_IMAGE
if ! images="$(docker compose -p home-erp-testqa -f deploy/compose.prod.yaml config --images 2>&1)"; then echo "$images"; echo "defect absent: the configuration refuses to resolve"; exit 0; fi
echo "$images"
if grep -q -- '-0\.2\.0$' <<<"$images"; then echo "DEFECT PRESENT: defaults to 0.2.0 images (code is 0.4.0-alpha.0)"; exit 1; fi
echo "defect absent"
