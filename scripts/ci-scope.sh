#!/usr/bin/env bash
# Prints `code=` and `database=` (true/false) for the changes since <base>.
#   scripts/ci-scope.sh <base commit>
# Anything unknown runs everything: a first push, a manual run, a base that is
# no longer in the history, a diff that fails or one that lists nothing.
set -euo pipefail
base="${1:-}"

everything() {
  printf 'code=true\ndatabase=true\n'
  exit 0
}

if [[ -z "$base" || "$base" =~ ^0+$ ]] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
  everything
fi

# Captured first: the status of a process substitution is lost, and a failed diff
# would read as "nothing changed". Three dots: what this branch changed since it
# left the base. Unquoted paths, so that non-ASCII names match the patterns.
if ! changed="$(git -c core.quotePath=false diff --name-only --no-renames "${base}...HEAD")"; then
  echo "ci-scope: git diff failed, running everything" >&2
  everything
fi

# Nothing listed is not "nothing to check": after a forced push backwards the
# base is ahead of HEAD and the diff from their merge base is empty.
[[ -n "$changed" ]] || everything

code=false
database=false
while IFS= read -r file; do
  case "$file" in
    # Documentation only. A README next to code does not change behaviour either.
    docs/* | *.md) ;;
    # What the integration tests depend on.
    apps/api/* | package.json | pnpm-lock.yaml | pnpm-workspace.yaml | tsconfig*.json | .github/workflows/ci.yml | scripts/ci-scope.sh | scripts/ci-integration.sh)
      code=true
      database=true
      ;;
    *) code=true ;;
  esac
done <<< "$changed"

printf 'code=%s\ndatabase=%s\n' "$code" "$database"
