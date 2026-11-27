#!/usr/bin/env bash
# usage: stack030.sh <mitigation dir name|none> <compose args...>
X=$SP/agents/xsec
m=$1; shift
export ENV_FILE=$X/v030/stack.env BACKUP_AGENT_ENV_FILE=$X/v030/stack.agent.env BACKUP_HOST_DIR=$X/v030/backups WEB_PORT=18501 HOME_ERP_IMAGE=home-erp-local-qa HOME_ERP_VERSION=0.3.0
cd $X/v030/deploy
files=(-f compose.prod.yaml)
[[ $m != none ]] && files+=(-f mitigations/$m/compose.yaml)
exec docker compose -p home-erp-testqaxsec "${files[@]}" "$@"
