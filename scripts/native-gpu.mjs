// Run Chrome directly on the host so Windows can select its native Direct3D adapter.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { join } from "node:path";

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

async function readPassword(input) {
  console.log("Native Chrome uses your desktop account. Only connect trusted devices.");
  console.log("Choose a unique session password (16+ characters, input hidden), then press Enter.");
  const prompt = createInterface({
    input,
    terminal: input.isTTY === true,
    historySize: 0,
    output: new Writable({
      write(_chunk, _encoding, done) {
        done();
      },
    }),
  });
  prompt.once("SIGINT", () => prompt.close());
  try {
    for await (const line of prompt) {
      if (line.trim().length < 16 || line.includes("\0"))
        throw new Error("Use a password of at least 16 characters.");
      return line;
    }
    throw new Error("No session password supplied.");
  } finally {
    prompt.close();
  }
}

export async function startNative(args, input) {
  const checkOnly = args.length === 1 && args[0] === "--check";
  if (args.length && !checkOnly) throw new Error("Usage: node scripts/native-gpu.mjs [--check]");
  if (process.getuid?.() === 0) throw new Error("Use an unprivileged desktop account.");

  const chrome = chromePath();
  if (!chrome || !existsSync(chrome)) throw new Error("Set CHROME_PATH to your Chrome executable.");

  // No shared profile, remote debug endpoint, persistent tokens or test auth bypass.
  for (const key of [
    "CHROME_USER_DATA_DIR",
    "BROWSER_CDP_URL",
    "MIRROR_E2E",
    "MIRROR_ACCESS_PASSWORD",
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
    MIRROR_GPU_CHECK: "1",
    MIRROR_GPU_CHECK_ONLY: checkOnly ? "1" : "0",
  });
  if (!checkOnly) process.env.MIRROR_ACCESS_PASSWORD = await readPassword(input);
  await import("../packages/gateway/dist/main.mjs");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startNative(process.argv.slice(2), process.stdin);
}
