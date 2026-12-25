import assert from "node:assert/strict";
import test from "node:test";
import { nextVersion, stamp } from "./version.mjs";

const base = "0.2.0-alpha.7";
test("uses an untagged version or the next numeric alpha in the current series", () => {
  assert.equal(nextVersion(base, []), base);
  assert.equal(nextVersion(base, ["v" + base]), "0.2.0-alpha.8");
  assert.equal(
    nextVersion(base, ["v0.2.0-alpha.10", "v0.2.0-alpha.9", "v0.3.0-alpha.55", "v0.2.0-beta.1"]),
    "0.2.0-alpha.11",
  );
  assert.throws(() => nextVersion("1.0.0", []));
});

const files = {
  "package.json": '{"version": "0.2.0-alpha.7"}',
  "android/build.sh": "code=${ANDROID_VERSION_CODE:-20007}",
  "ios/project.yml": "CURRENT_PROJECT_VERSION: 7",
  "docs/containers.md": "v0.2.0-alpha.7/remote-browser-0.2.0-alpha.7-linux-arm64.tar.gz",
};

test("stamps Android, Apple, container docs and the root package together", () => {
  const result = stamp("0.2.0-alpha.12", (file) => files[file]);
  assert.equal(JSON.parse(result["package.json"]).version, "0.2.0-alpha.12");
  assert.equal(result["android/build.sh"], "code=${ANDROID_VERSION_CODE:-20012}");
  assert.equal(result["ios/project.yml"], "CURRENT_PROJECT_VERSION: 12");
  assert.equal(
    result["docs/containers.md"],
    "v0.2.0-alpha.12/remote-browser-0.2.0-alpha.12-linux-arm64.tar.gz",
  );
});
test("rejects downgrades, unexpected inputs and missing build numbers", () => {
  for (const version of [
    "0.2.0-alpha.6",
    "0.3.0-alpha.9",
    "0.2.0-alpha.8/other",
    "0.2.0-alpha.9999999999",
  ]) {
    assert.throws(() => stamp(version, (file) => files[file]));
  }
  assert.throws(() =>
    stamp("0.2.0-alpha.8", (file) => (file === "ios/project.yml" ? "" : files[file])),
  );
});
