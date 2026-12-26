import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const base = JSON.parse(readFileSync("package.json", "utf8")).version;
const merge = {
  merged_at: "2026-12-26T00:00:00Z",
  number: 42,
  base: { ref: "main", repo: { full_name: "owner/project" } },
  merge_commit_sha: "abc",
};

function plan(t, pulls, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "release-plan-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const mock = (name, body) =>
    writeFileSync(join(dir, name), "#!/usr/bin/env bash\nset -eu\n" + body + "\n", { mode: 0o755 });
  mock("sleep", "true");
  mock(
    "gh",
    `[[ "$*" == "api --paginate repos/owner/project/commits/abc/pulls" ]]
echo "$PULLS"`,
  );
  mock(
    "git",
    `case "$*" in
"rev-parse HEAD") echo abc ;;
"tag --points-at HEAD") echo "$CURRENT_TAGS" ;;
"tag --list") echo v0.2.0-alpha.8 ;;
*) exit 1 ;;
esac`,
  );
  const output = join(dir, "output");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["scripts/release/plan.sh"], {
    env: {
      PATH: dir + ":" + process.env.PATH,
      GITHUB_REF: "refs/heads/main",
      GITHUB_REPOSITORY: "owner/project",
      GITHUB_SHA: "abc",
      GITHUB_EVENT_NAME: "push",
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: join(dir, "summary"),
      CURRENT_TAGS: "",
      PULLS: JSON.stringify(pulls),
      ...extra,
    },
    encoding: "utf8",
  });
  return { status: result.status, output: readFileSync(output, "utf8").trim() };
}

test("publish only the exact result of a PR merged into this repository's main", (t) => {
  const ci = { status: 0, output: "mode=ci-only" };
  assert.deepEqual(plan(t, [merge]), {
    status: 0,
    output: "mode=publish-release\nversion=" + base,
  });
  for (const prs of [
    [],
    [{ ...merge, merged_at: null }],
    [{ ...merge, merge_commit_sha: "older" }],
    [{ ...merge, base: { ...merge.base, ref: "other" } }],
    [{ ...merge, base: { ...merge.base, repo: { full_name: "other/project" } } }],
  ])
    assert.deepEqual(plan(t, prs), ci);
  assert.deepEqual(plan(t, [merge], { CURRENT_TAGS: "v0.2.0" }), ci);
});

test("manual modes are explicit and require the selected main checkout", (t) => {
  const manual = { GITHUB_EVENT_NAME: "workflow_dispatch" };
  for (const mode of ["draft", "verify-only", "publish-release"]) {
    assert.deepEqual(plan(t, [], { ...manual, MODE: mode }), {
      status: 0,
      output: "mode=" + mode + "\nversion=" + base,
    });
  }
  for (const extra of [
    manual,
    { GITHUB_EVENT_NAME: "pull_request" },
    { GITHUB_REF: "refs/heads/topic" },
    { GITHUB_SHA: "wrong" },
  ]) {
    assert.notEqual(plan(t, [merge], extra).status, 0);
  }
});
