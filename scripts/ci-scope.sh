#!/usr/bin/env bash
# Prints what the changes since <base> need, one `name=true|false` per line:
#   code      a check that needs the code (install, lint, build) runs
#   database  the PostgreSQL integration tests run (API, migrations, shared gates)
#   api       typecheck and unit tests of apps/api run
#   web       typecheck and unit tests of apps/web run
#   other     typecheck and unit tests of the other packages run
#   storybook the Storybook static build runs (its inputs changed: components, stories, config, styles)
#   all       everything runs (a shared file changed, or the scope is unknown)
#   scripts/ci-scope.sh <base commit>
# Anything unknown runs everything: a first push, a manual run, a base that is
# no longer in the history, a diff that fails or one that lists nothing.
set -euo pipefail
base="${1:-}"

everything() {
  printf 'code=true\ndatabase=true\napi=true\nweb=true\nother=true\nstorybook=true\nall=true\n'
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
api=false
web=false
other=false
storybook=false
all=false
while IFS= read -r file; do
  case "$file" in
    # Documentation only. A README next to code does not change behaviour either.
    docs/* | *.md) ;;
    # Shared inputs of every package: the install, the workspace and the CI itself.
    package.json | pnpm-lock.yaml | pnpm-workspace.yaml | tsconfig*.json | .github/workflows/* | scripts/ci-scope.sh | scripts/ci-run.sh | scripts/ci-integration.sh | scripts/secret-scan.sh | eslint.config.* | .nvmrc)
      all=true
      ;;
    # A shared package (ADR-0036 and later): its consumers are not known here, so everything runs.
    packages/*)
      all=true
      ;;
    # The API, and what its integration tests depend on.
    apps/api/*)
      code=true
      api=true
      database=true
      ;;
    # The design system: its components, stories, Storybook configuration and the global styles it renders.
    apps/web/src/ui/* | apps/web/.storybook/* | apps/web/src/styles.css)
      code=true
      web=true
      storybook=true
      ;;
    apps/web/*)
      code=true
      web=true
      ;;
    # Any other code (other packages, deploy files, scripts): checked as the other packages.
    *)
      code=true
      other=true
      ;;
  esac
done <<< "$changed"

if [[ "$all" == true ]]; then
  everything
fi

printf 'code=%s\ndatabase=%s\napi=%s\nweb=%s\nother=%s\nstorybook=%s\nall=%s\n' "$code" "$database" "$api" "$web" "$other" "$storybook" "$all"
