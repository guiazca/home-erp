#!/usr/bin/env bash
# Prints `code=` and `database=` (true/false) for the changes since <base>.
#   scripts/ci-scope.sh <base commit>
# Anything unknown runs everything: a first push, a manual run or a base that is
# no longer in the history.
set -euo pipefail
base="${1:-}"

if [[ -z "$base" || "$base" =~ ^0+$ ]] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  printf 'code=true\ndatabase=true\n'
  exit 0
fi

code=false
database=false
while IFS= read -r file; do
  case "$file" in
    # Documentation only. A README next to code does not change behaviour either.
    docs/* | *.md) ;;
    # What the integration tests depend on.
    apps/api/* | package.json | pnpm-lock.yaml | pnpm-workspace.yaml | tsconfig*.json | .github/workflows/ci.yml | scripts/ci-scope.sh)
      code=true
      database=true
      ;;
    *) code=true ;;
  esac
# Three dots: what this branch changed since it left the base.
done < <(git diff --name-only --no-renames "${base}...HEAD")

printf 'code=%s\ndatabase=%s\n' "$code" "$database"
