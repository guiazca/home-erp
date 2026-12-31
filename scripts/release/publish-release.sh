#!/usr/bin/env bash
# Publishes the GitHub Release of a stable or beta version, with its notes and manifest.
# The owner may create the tag from a phone, by publishing a pre-release for it on
# github.com. That release already exists here, so it is completed instead of created.
#
#   scripts/release/publish-release.sh <version> <stable|beta> <folder with notes.md, manifest.json(.sha256)>
set -euo pipefail

version="${1:?version}" channel="${2:?channel}" out="${3:?folder}"
tag="v$version"
case "$channel" in
  stable) flags=(--prerelease=false --latest) ;;
  beta) flags=(--prerelease --latest=false) ;;
  *) echo "Canal inválido: $channel" >&2; exit 1 ;;
esac
flags+=(--verify-tag --title "Home ERP $version" --notes-file "$out/notes.md")
files=("$out/manifest.json" "$out/manifest.json.sha256")

if gh release view "$tag" >/dev/null 2>&1; then
  # Files first: the release only becomes final once it is complete.
  gh release upload "$tag" "${files[@]}" --clobber
  gh release edit "$tag" "${flags[@]}"
else
  gh release create "$tag" "${flags[@]}" "${files[@]}"
fi
