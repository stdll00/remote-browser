/** Host the synthetic microphone fixture on loopback inside the browser's network namespace. */
import { setTimeout as sleep } from "node:timers/promises";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { micFixture, testMicrophone } from "./mic-smoke";

async function main() {
  const [browserId, gatewayImage] = process.argv.slice(2);
  const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
  const fixture = docker(
    "run",
    "--detach",
    "--rm",
    "--init",
    "--read-only",
    "--cap-drop=ALL",
    "--network",
    "container:" + browserId,
    gatewayImage!,
    "node",
    "-e",
    'require("node:http").createServer((req,res)=>res.writeHead(200,{"Content-Type":"text/html"}).end(process.argv[1])).listen(4159,"127.0.0.1")',
    micFixture,
  );
  try {
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    });
    try {
      const page = await browser.newPage({ hasTouch: true });
      page.setDefaultTimeout(20000);
      let acknowledged = false;
      let packets = 0;
      page.on("websocket", (ws) =>
        ws.on("framesent", ({ payload }) => {
          const msg = JSON.parse(String(payload));
          if (msg.action === "audio") packets++;
          if (msg.t === "view") acknowledged = false;
          if (msg.t === "view-ack") acknowledged = true;
        }),
      );
      await page.goto("http://127.0.0.1:" + process.env.REMOTE_BROWSER_PORT);
      await page.locator("[name=password]").fill(process.env.MIRROR_ACCESS_PASSWORD!);
      await page.locator("button").tap();
      await page.locator('#connection-state[data-state="open"]').waitFor();
      if (process.env.MIRROR_GPU_CHECK === "1") {
        await page.getByLabel("Toggle connection diagnostics").click();
        const gpu = page.locator(".host-gpu");
        await gpu.waitFor();
        if (
          !["hardware", "software", "unverified", "unavailable"].includes(
            (await gpu.getAttribute("data-status")) ?? "",
          )
        ) {
          throw new Error("Host WebGPU probe failed");
        }
        console.log("Container WebGPU status", await gpu.getAttribute("data-status"));
        await page.getByLabel("Toggle connection diagnostics").click();
      }
      await page.locator("#urlbar input:enabled").waitFor();
      for (let i = 0; i < 150 && !acknowledged; i++) await sleep(100);
      if (!acknowledged) throw new Error("Viewport acknowledgement timed out");
      await testMicrophone(page, "http://127.0.0.1:4159", () => packets);
    } finally {
      await browser.close();
    }
  } finally {
    docker("stop", "--time", "3", fixture);
  }
}

main().catch((error) => {
  console.error(error);
  if (process.env.GITHUB_ACTIONS)
    console.error("::error::" + String(error).replaceAll("\n", "%0A").slice(0, 800));
  process.exitCode = 1;
});
