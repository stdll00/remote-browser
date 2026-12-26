import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

// The fake CLI records writes locally. No network or GitHub credentials are used.
const fakeGh = `#!/usr/bin/env bash
set -eu
case "$*" in
  *git/ref/heads/main*) if [[ $CASE == advanced ]]; then echo newer; else echo "$GITHUB_SHA"; fi ;;
  *git/matching-refs*) if [[ $CASE == tag ]]; then echo "refs/tags/v$VERSION"; fi ;;
  *git/ref/tags/*) echo "$GITHUB_SHA" ;;
  *--paginate*) if [[ $CASE == draft ]]; then echo "v$VERSION"; fi ;;
  *"--method POST"*)
    [[ "$*" == *"draft=true"* && "$*" == *"prerelease=false"* && "$*" == *"target_commitish=$GITHUB_SHA"* ]]
    echo create >> ../calls
    echo '{"id":1,"tag_name":"v0.2.0","draft":true,"prerelease":false,"target_commitish":"abc","html_url":"draft"}' > ../draft
    cat ../draft ;;
  "release upload "*)
    echo upload >> ../calls
    [[ "$*" != *--clobber* ]]
    ;;
  *"--method PATCH"*)
    [[ "$*" == *"draft=false"* && "$*" == *"prerelease=false"* && "$*" == *"make_latest=true"* ]]
    echo publish >> ../calls
    echo '{"draft":false,"prerelease":false,"tag_name":"v0.2.0","html_url":"published"}'  ;;
  *releases/1)
    sha256sum * | jq -Rn '[inputs|split("  ")|{digest:("sha256:"+.[0]),name:.[1],state:"uploaded"}]' > ../assets
    if [[ $CASE == corrupt ]]; then sed -i 's/sha256:/bad:/' ../assets; fi
    jq --slurpfile assets ../assets '.assets=$assets[0]' ../draft ;;
  *) echo "Unexpected gh invocation" >&2; exit 1 ;;
esac
`;

function run(t, mode, scenario = "normal", version = "0.2.0") {
  const root = mkdtempSync(join(tmpdir(), "preview-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "release"));
  writeFileSync(join(root, "calls"), "");
  writeFileSync(join(root, "gh"), fakeGh, { mode: 0o755 });
  for (let i = 1; i <= 11; i++) writeFileSync(join(root, "release", "sample" + i), "");
  writeFileSync(
    join(root, "release", "SHA256SUMS"),
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  sample1\n",
  );
  const result = spawnSync("bash", [resolve("scripts/release/publish.sh")], {
    cwd: root,
    env: {
      PATH: root + ":" + process.env.PATH,
      GITHUB_REF: "refs/heads/main",
      GITHUB_SHA: "abc",
      GITHUB_REPOSITORY: "test/local",
      GITHUB_STEP_SUMMARY: join(root, "summary"),
      VERSION: version,
      MODE: mode,
      CASE: scenario,
    },
    encoding: "utf8",
  });
  return { result, calls: readFileSync(join(root, "calls"), "utf8").trim() };
}

test("verify-only, legacy prerelease mode and alpha versions cannot write", (t) => {
  for (const [mode, version] of [
    ["verify-only", "0.2.0"],
    ["publish-prerelease", "0.2.0"],
    ["publish-release", "0.2.0-alpha.9"],
  ]) {
    const { result, calls } = run(t, mode, "normal", version);
    assert.notEqual(result.status, 0);
    assert.equal(calls, "");
  }
});

test("stable publication follows draft upload and digest verification", (t) => {
  const { result, calls } = run(t, "publish-release");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(calls, "create\nupload\npublish");
});
test("draft mode leaves the verified files for review", (t) => {
  const { result, calls } = run(t, "draft");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(calls, "create\nupload");
});
test("a digest mismatch keeps the draft private", (t) => {
  const { result, calls } = run(t, "publish-release", "corrupt");
  assert.notEqual(result.status, 0);
  assert.equal(calls, "create\nupload");
});
test("never replace existing tags or drafts", (t) => {
  for (const scenario of ["tag", "draft", "advanced"]) {
    const { result, calls } = run(t, "publish-release", scenario);
    assert.notEqual(result.status, 0);
    assert.equal(calls, "");
  }
});
