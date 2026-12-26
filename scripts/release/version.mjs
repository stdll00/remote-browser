import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function stable(version) {
  const match = /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*))\.(0|[1-9]\d*)$/.exec(version);
  if (!match || !Number.isSafeInteger(Number(match[2]))) {
    throw new Error("Expected a stable release version such as 0.2.0");
  }
  return { series: match[1], patch: Number(match[2]) };
}

export function nextVersion(base, tags) {
  const { series, patch } = stable(base);
  const prefix = `v${series}.`;
  let next = patch;
  for (const tag of tags) {
    if (!tag.startsWith(prefix) || !/^(0|[1-9]\d*)$/.test(tag.slice(prefix.length))) continue;
    next = Math.max(next, Number(tag.slice(prefix.length)) + 1);
  }
  const version = `${series}.${next}`;
  stable(version);
  return version;
}

// Stamp only the disposable build checkout. The release tag points at the
// exact main revision selected in Actions and no bot commit is pushed.
export function stamp(version, read = (file) => readFileSync(file, "utf8")) {
  const manifest = read("package.json");
  const base = JSON.parse(manifest).version;
  const from = stable(base);
  const to = stable(version);
  const delta = to.patch - from.patch;
  if (from.series !== to.series || delta < 0)
    throw new Error("Invalid release series or downgrade");
  const android = read("android/build.sh");
  const ios = read("ios/project.yml");
  if (!ios.includes(`MARKETING_VERSION: "${base}"`))
    throw new Error("iOS marketing version must match package.json");
  const code = Number(/ANDROID_VERSION_CODE:-(\d+)}/.exec(android)?.[1]) + delta;
  const build = Number(/CURRENT_PROJECT_VERSION: (\d+)/.exec(ios)?.[1]) + delta;
  if (!Number.isSafeInteger(code) || code > 2100000000 || !Number.isSafeInteger(build)) {
    throw new Error("Invalid mobile build numbers");
  }
  return {
    "package.json": manifest.replace(`"version": "${base}"`, `"version": "${version}"`),
    "android/build.sh": android.replace(
      /ANDROID_VERSION_CODE:-\d+}/,
      `ANDROID_VERSION_CODE:-${code}}`,
    ),
    "ios/project.yml": ios
      .replace(`MARKETING_VERSION: "${base}"`, `MARKETING_VERSION: "${version}"`)
      .replace(/CURRENT_PROJECT_VERSION: \d+/, `CURRENT_PROJECT_VERSION: ${build}`),
    "docs/containers.md": read("docs/containers.md").replaceAll(base, version),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, version] = process.argv.slice(2);
  if (command === "next") {
    const base = JSON.parse(readFileSync("package.json", "utf8")).version;
    const tags = execFileSync("git", ["tag", "--list"], { encoding: "utf8" }).split("\n");
    const next = nextVersion(base, tags);
    stamp(next);
    console.log(next);
  } else if (command === "stamp") {
    for (const [file, content] of Object.entries(stamp(version))) writeFileSync(file, content);
  } else {
    throw new Error("Use next or stamp <version>");
  }
}
