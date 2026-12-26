#!/usr/bin/env bash
# Runs on the trusted main checkout. Only a merged PR whose result is this
# exact push can authorize automatic publication. Other pushes still run CI.
set -euo pipefail
[[ $GITHUB_REF == refs/heads/main && $(git rev-parse HEAD) == "$GITHUB_SHA" ]]

ci_only() {
  echo "mode=ci-only" >> "$GITHUB_OUTPUT"
  echo "CI only. $1" >> "$GITHUB_STEP_SUMMARY"
  exit 0
}

case "$GITHUB_EVENT_NAME" in
  push)
    # GitHub may index the PR a few seconds after delivering its push.
    for delay in 0 3 8; do
      sleep "$delay"
      merged=$(gh api --paginate "repos/$GITHUB_REPOSITORY/commits/$GITHUB_SHA/pulls" |
        jq -r '.[] | select(.merged_at != null and .base.ref=="main"
          and .base.repo.full_name==env.GITHUB_REPOSITORY
          and .merge_commit_sha==env.GITHUB_SHA) | .number')
      [[ -z "$merged" ]] || break
    done
    [[ -n "$merged" ]] || ci_only "No matching merged pull request for $GITHUB_SHA."
    MODE=publish-release
    ;;
  workflow_dispatch)
    [[ $MODE == publish-release || $MODE == draft || $MODE == verify-only ]]
    ;;
  *) exit 1 ;;
esac

existing=$(git tag --points-at HEAD)
if [[ $MODE != verify-only ]] && grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$' <<< "$existing"; then
  ci_only "This commit already has a release tag."
fi
version=$(node scripts/release/version.mjs next)
echo "mode=$MODE" >> "$GITHUB_OUTPUT"
echo "version=$version" >> "$GITHUB_OUTPUT"
echo "Building v$version from $GITHUB_SHA ($MODE)" >> "$GITHUB_STEP_SUMMARY"
