import assert from "node:assert/strict";
import test from "node:test";
import { nextVersion, stamp } from "./version.mjs";

const base = "0.2.0";
test("promotes the alpha series to a stable version and increments patches numerically", () => {
  assert.equal(nextVersion(base, []), base);
  assert.equal(nextVersion(base, ["v0.2.0-alpha.8", "v0.1.9"]), base);
  assert.equal(nextVersion(base, ["v" + base]), "0.2.1");
  assert.equal(
    nextVersion(base, ["v0.2.10", "v0.2.9", "v0.3.55", "v0.2.20-beta.1", "v0.2.099"]),
    "0.2.11",
  );
  assert.equal(nextVersion("0.3.0", ["v0.2.11"]), "0.3.0");
  assert.throws(() => nextVersion("0.2.0-alpha.7", []));
});

const files = {
  "package.json": '{"version": "0.2.0"}',
  "android/build.sh": "code=${ANDROID_VERSION_CODE:-20009}",
  "ios/project.yml": 'MARKETING_VERSION: "0.2.0"\nCURRENT_PROJECT_VERSION: 9',
  "docs/containers.md": "v0.2.0/remote-browser-0.2.0-linux-arm64.tar.gz",
};

test("stamps Android, Apple, container docs and the root package together", () => {
  assert.deepEqual(
    stamp(base, (file) => files[file]),
    files,
  );
  const result = stamp("0.2.1", (file) => files[file]);
  assert.equal(JSON.parse(result["package.json"]).version, "0.2.1");
  assert.equal(result["android/build.sh"], "code=${ANDROID_VERSION_CODE:-20010}");
  assert.equal(
    result["ios/project.yml"],
    'MARKETING_VERSION: "0.2.1"\nCURRENT_PROJECT_VERSION: 10',
  );
  assert.equal(result["docs/containers.md"], "v0.2.1/remote-browser-0.2.1-linux-arm64.tar.gz");
});
test("rejects downgrades, unexpected inputs and missing build numbers", () => {
  for (const version of ["0.1.999", "0.3.0", "0.2.1/other", "0.2.1-alpha.1", "0.2.9999999999"]) {
    assert.throws(() => stamp(version, (file) => files[file]));
  }
  for (const ios of [
    "",
    'MARKETING_VERSION: "0.2.0"',
    'MARKETING_VERSION: "0.2.1"\nCURRENT_PROJECT_VERSION: 1',
  ]) {
    assert.throws(() => stamp("0.2.1", (file) => (file === "ios/project.yml" ? ios : files[file])));
  }
});
