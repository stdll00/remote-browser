#!/usr/bin/env bash
# Create a new draft. Never replace a tag, a draft, or a published download.
set -euo pipefail
[[ $GITHUB_REF == refs/heads/main ]]
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ $MODE == draft || $MODE == publish-release ]]
tag="v$VERSION"
repo="repos/$GITHUB_REPOSITORY"
check_source() {
  local main tags
  main=$(gh api "$repo/git/ref/heads/main" --jq .object.sha)
  [[ $main == "$GITHUB_SHA" ]] || { echo "::error::main changed. Run Release again from main."; exit 1; }
  tags=$(gh api "$repo/git/matching-refs/tags/$tag" --jq '.[].ref')
  if grep -Fxq "refs/tags/$tag" <<< "$tags"; then
    echo "::error::$tag already exists."
    exit 1
  fi
}
check_source
releases=$(gh api --paginate "$repo/releases?per_page=100" --jq '.[].tag_name')
if grep -Fxq "$tag" <<< "$releases"; then
  echo "::error::Review the existing $tag draft or release. No files were changed."
  exit 1
fi
cd release
sha256sum -c SHA256SUMS
files=(*)
[[ ${#files[@]} == 12 ]]
draft=$(gh api --method POST "$repo/releases" -f tag_name="$tag" -f name="Remote Browser $tag" \
  -f target_commitish="$GITHUB_SHA" -F draft=true -F prerelease=false \
  -F generate_release_notes=true -F body=@../scripts/release/notes.md)
id=$(jq -er --arg sha "$GITHUB_SHA" --arg tag "$tag" '
  select(.draft and .prerelease == false and .tag_name==$tag and .target_commitish==$sha) | .id
' <<< "$draft")
echo "[Review the draft]($(jq -r .html_url <<< "$draft"))" >> "$GITHUB_STEP_SUMMARY"
gh release upload "$tag" --repo "$GITHUB_REPOSITORY" "${files[@]}"
remote=$(gh api "$repo/releases/$id")
jq -e --arg tag "$tag" --arg sha "$GITHUB_SHA" '
  .draft and .prerelease == false and .tag_name==$tag and .target_commitish==$sha and (.assets|length)==12
' <<< "$remote" >/dev/null
for file in "${files[@]}"; do
  digest=$(jq -er --arg name "$file" '.assets[] | select(.name==$name and .state=="uploaded") | .digest' <<< "$remote")
  [[ $digest == "sha256:$(sha256sum "$file" | cut -d " " -f1)" ]] || { echo "::error::Digest mismatch for $file"; exit 1; }
done
if [[ $MODE == publish-release ]]; then
  check_source
  published=$(gh api --method PATCH "$repo/releases/$id" -F draft=false -F prerelease=false -f make_latest=true)
  url=$(jq -er --arg tag "$tag" 'select(.tag_name==$tag and .draft==false and .prerelease==false) | .html_url' <<< "$published")
  [[ $(gh api "$repo/git/ref/tags/$tag" --jq .object.sha) == "$GITHUB_SHA" ]]
  echo "[Published $tag]($url)" >> "$GITHUB_STEP_SUMMARY"
fi
