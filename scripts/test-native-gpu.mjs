// Exercise the extracted host without access to the checkout's node_modules.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const entry = resolve(process.argv[2], "scripts/native-gpu.mjs");
const WebSocket = createRequire(entry)("ws");
const port = "18091";
const origin = "http://127.0.0.1:" + port;
const timeout = setTimeout(() => {
  console.error("::error::Native Chrome startup or viewer handshake timed out");
  process.exit(1);
}, 90000);

async function smoke() {
  Object.assign(process.env, {
    REMOTE_BROWSER_PORT: port,
    MIRROR_E2E: "1",
    GATEWAY_HOST: "0.0.0.0",
    CHROME_USER_DATA_DIR: "untrusted-profile",
    BROWSER_CDP_URL: "http://127.0.0.1:1",
  });
  const { startNative } = await import(pathToFileURL(entry));
  const password = randomBytes(24).toString("base64url");
  await assert.rejects(startNative([], Readable.from(["short\n"])), /at least 16/);
  await startNative([], Readable.from([password + "\n"]));
  assert.equal(process.env.MIRROR_ACCESS_PASSWORD, undefined);
  assert.equal(process.env.GATEWAY_HOST, "127.0.0.1");
  assert.equal(process.env.CHROME_USER_DATA_DIR, undefined);
  const gated = await fetch(origin, { redirect: "manual", headers: { accept: "text/html" } });
  assert.equal(gated.headers.get("location"), "/gate");
  const login = await fetch(origin + "/gate", {
    method: "POST",
    redirect: "manual",
    body: new URLSearchParams({ password }),
  });
  assert.equal(login.status, 303);
  const cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const viewer = await fetch(origin, { headers: { cookie }, redirect: "manual" });
  assert.equal(viewer.status, 200);
  assert.match(await viewer.text(), /<script/);
  const socket = new WebSocket(origin.replace("http:", "ws:") + "/ws", {
    origin,
    headers: { cookie },
  });
  try {
    const gpu = await new Promise((resolve, reject) => {
      socket.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.t === "hello") resolve(msg.gpu);
      });
      socket.on("error", reject);
      socket.on("close", () => reject(new Error("Disconnected before hello")));
    });
    console.log("Authenticated host GPU report", gpu);
    assert.ok(["hardware", "software", "unverified", "unavailable"].includes(gpu?.status));
  } finally {
    socket.close();
  }
}

try {
  await smoke();
  clearTimeout(timeout);
  process.emit("SIGTERM", "SIGTERM");
} catch (err) {
  console.error("::error::" + String(err).replaceAll("\n", "%0A").slice(0, 800));
  process.exit(1);
}
