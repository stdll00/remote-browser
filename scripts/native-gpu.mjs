// Run Chrome directly on the host so Windows can select its native Direct3D adapter.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const checkOnly = args.length === 1 && args[0] === "--check";
if (args.length && !checkOnly) throw new Error("Usage: node scripts/native-gpu.mjs [--check]");
if (process.getuid?.() === 0) throw new Error("Use an unprivileged desktop account.");

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  if (process.platform === "win32") {
    for (const key of ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]) {
      if (!process.env[key]) continue;
      const file = join(process.env[key], "Google", "Chrome", "Application", "chrome.exe");
      if (existsSync(file)) return file;
    }
  } else if (process.platform === "darwin") {
    return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  } else {
    return ["/usr/bin/google-chrome", "/usr/bin/chromium"].find((file) => existsSync(file));
  }
}
const chrome = chromePath();
if (!chrome || !existsSync(chrome)) throw new Error("Set CHROME_PATH to your Chrome executable.");

// No shared profile, remote debug endpoint, persistent tokens or test auth bypass.
for (const key of [
  "CHROME_USER_DATA_DIR",
  "BROWSER_CDP_URL",
  "MIRROR_E2E",
  "MIRROR_AUTH_SECRET",
  "MIRROR_ACCESS_SECRET",
  "VIEWER_DIST_ROOT",
])
  delete process.env[key];
Object.assign(process.env, {
  CHROME_PATH: chrome,
  CHROME_HEADFUL: "1",
  GATEWAY_HOST: "127.0.0.1",
  GATEWAY_PORT: process.env.REMOTE_BROWSER_PORT || "8080",
  MIRROR_ACCESS_PASSWORD: randomBytes(24).toString("base64url"),
  MIRROR_GPU_CHECK: "1",
  MIRROR_GPU_CHECK_ONLY: checkOnly ? "1" : "0",
});
if (!checkOnly) {
  console.log("Native Chrome uses your desktop account. Only connect trusted devices.");
  console.log("One-session password:", process.env.MIRROR_ACCESS_PASSWORD);
}
await import("../packages/gateway/dist/main.mjs");
