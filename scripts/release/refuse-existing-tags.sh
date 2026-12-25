#!/usr/bin/env bash
# Published version tags are immutable. Stops the release when one of them already
# exists, and also when the registry does not give a clear answer (senior review
# L01-01): an expired login, a rate limit or a network failure is not "it does not exist".
#
#   scripts/release/refuse-existing-tags.sh <image repository> <tag>...
set -euo pipefail

repo="${1:?Uso: refuse-existing-tags.sh <repositório> <tag>...}"
shift
[[ $# -gt 0 ]] || { echo "Nenhuma tag para verificar." >&2; exit 1; }

for tag in "$@"; do
  ref="$repo:$tag"
  if answer="$(docker buildx imagetools inspect "$ref" 2>&1)"; then
    echo "A tag $ref já existe. Uma versão publicada não se reescreve; use outra versão." >&2
    exit 1
  fi
  # The only answer that means "free": the registry says that this very reference was not found.
  # Compared as text, line by line, so that no other error that mentions "not found" counts.
  if grep -qxF -e "ERROR: $ref: not found" -e "ERROR: docker.io/$ref: not found" <<< "$answer"; then
    echo "A tag $ref está livre."
    continue
  fi
  echo "Não foi possível confirmar se a tag $ref já existe. Nada é publicado; volte a correr a release. Resposta do registo:" >&2
  echo "$answer" >&2
  exit 1
done
