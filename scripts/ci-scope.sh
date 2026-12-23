#!/usr/bin/env bash
# Decides which CI jobs a change needs, one `name=true|false` per line:
#   fe         front-end checks run (apps/web: lint, typecheck, unit tests, build)
#   storybook  the Storybook static build runs (components, stories, Storybook config)
#   be         back-end checks run (apps/api: lint, typecheck, unit tests; other packages)
#   database   the PostgreSQL integration tests run (apps/api, or everything)
#   backup     the backup-agent integration suite runs (scripts/ci-backup.sh, needs Docker)
#   all        everything runs (a shared file changed, or the scope is unknown)
#   scripts/ci-scope.sh <base commit>
# Anything unknown runs everything: a first push, a manual run, a base that is
# no longer in the history, a diff that fails or one that lists nothing.
set -euo pipefail
base="${1:-}"

fe=false
storybook=false
be=false
database=false
backup=false
all=false

emit() {
  printf 'fe=%s\nstorybook=%s\nbe=%s\ndatabase=%s\nbackup=%s\nall=%s\n' "$fe" "$storybook" "$be" "$database" "$backup" "$all"
}

everything() {
  fe=true
  storybook=true
  be=true
  database=true
  backup=true
  all=true
  emit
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

# Lists the workspace importers of a lockfile revision: `.`, `apps/api`, ...
importers_of() {
  git show "$1:pnpm-lock.yaml" 2>/dev/null | awk '
    /^importers:/ {on=1; next}
    on && /^[^ ]/ {on=0}
    on && /^  [^ ].*:$/ {sub(/^  /, ""); sub(/:$/, ""); print}'
}

# The text of one importer block in a lockfile revision.
importer_block() {
  git show "$1:pnpm-lock.yaml" 2>/dev/null | awk -v key="  $2:" '
    $0 == key {on=1; next}
    on && /^  [^ ]/ {on=0}
    on && /^[^ ]/ {on=0}
    on {print}'
}

# A lockfile change needs a job only where its importer changed. A transitive
# package used by the back end without an importer change is not seen here. The owner
# accepted that residual risk on 19/12/2026, in exchange for not running the back end on
# every front-end dependency change.
lock_changed() {
  if ! git cat-file -e "${base}:pnpm-lock.yaml" 2>/dev/null || ! git cat-file -e "HEAD:pnpm-lock.yaml" 2>/dev/null; then
    everything
  fi
  local names name
  names="$( { importers_of "$base"; importers_of HEAD; } | sort -u)"
  while IFS= read -r name; do
    [[ -n "$name" ]] || continue
    if [[ "$(importer_block "$base" "$name")" != "$(importer_block HEAD "$name")" ]]; then
      case "$name" in
        apps/api) be=true; database=true ;;
        apps/web) fe=true; storybook=true ;;
        *) all=true ;;  # the root or a shared package: its consumers are not known here
      esac
    fi
  done <<< "$names"
}

while IFS= read -r file; do
  case "$file" in
    # Documentation only. A README next to code does not change behaviour either.
    docs/* | *.md) ;;
    # The CI itself, the workspace, the shared packages and the root manifest: everything runs.
    .github/workflows/* | scripts/ci-*.sh | scripts/secret-scan.sh | package.json | pnpm-workspace.yaml | tsconfig*.json | .nvmrc | packages/*)
      all=true
      ;;
    # The lockfile is judged importer by importer.
    pnpm-lock.yaml)
      lock_changed
      ;;
    # Lint rules apply to the front end and the back end.
    eslint.config.*)
      fe=true
      be=true
      ;;
    # The API, and what its integration tests depend on.
    apps/api/*)
      be=true
      database=true
      ;;
    # Other back-end apps: their unit tests run in the back-end job, without the database.
    apps/mcp-server/*)
      be=true
      ;;
    # The backup agent: its unit tests, and the suite that runs it against real Docker and PostgreSQL.
    apps/backup-agent/* | deploy/Dockerfile.backup-agent)
      be=true
      backup=true
      ;;
    # Backup and restore rehearsals: the suite that runs them is the backup job.
    scripts/test-backup-* | scripts/test-restore-* | scripts/test-bkp* | scripts/test-upgrade.mjs | scripts/test-boot-guard.mjs | scripts/test-archive-members.sh)
      backup=true
      ;;
    # Design system: components, stories, Storybook configuration and the styles they render.
    apps/web/src/ui/* | apps/web/src/styles.css)
      fe=true
      storybook=true
      ;;
    apps/web/.storybook/*)
      storybook=true
      ;;
    # The front-end manifest changes the build and the Storybook dependencies.
    apps/web/package.json)
      fe=true
      storybook=true
      ;;
    apps/web/*)
      fe=true
      ;;
    # Anything else (deploy files, scripts, other apps): not known, so everything runs.
    *)
      all=true
      ;;
  esac
done <<< "$changed"

if [[ "$all" == true ]]; then
  everything
fi

emit
