/** Exercise a password-protected, built viewer and its real Chromium with touch input. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { hybridFixture, testHybrid } from "./hybrid-smoke";
import { imeFixture, testIme } from "./ime-smoke";
import { pinFixture, testTabPin } from "./tab-pin-smoke";
import { testDeviceApproval } from "./device-smoke";
import { micFixture, testMicrophone } from "./mic-smoke";
import { chromium } from "playwright";

async function bind(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  return address.port;
}

async function main() {
  const html = await readFile("packages/gateway/demo/postcard.html");
  const inputResult = Promise.withResolvers<string>();
  const pages = new Map([
    ["/pin", pinFixture],
    ["/hybrid", hybridFixture],
    ["/other", `<title>Popup</title><script>opener.postMessage("ready", location.origin)</script>`],
    ["/ime", imeFixture],
    ["/mic", micFixture],
  ]);
  const fixture = createServer((request, reply) => {
    if (request.url?.startsWith("/pin-result?")) {
      inputResult.resolve(decodeURIComponent(request.url.slice("/pin-result?".length)));
      reply.writeHead(204).end();
      return;
    }
    reply.writeHead(200, { "Content-Type": "text/html" }).end(pages.get(request.url ?? "") ?? html);
  });
  const app = "http://127.0.0.1:" + (await bind(fixture));
  const reservation = createServer();
  const port = await bind(reservation);
  reservation.close();
  const url = "http://127.0.0.1:" + port;
  const password = randomBytes(16).toString("hex");
  const executablePath = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
  const gateway = spawn(process.execPath, ["packages/gateway/dist/main.mjs"], {
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      CHROME_PATH: executablePath,
      GATEWAY_PORT: String(port),
      MIRROR_ACCESS_PASSWORD: password,
    },
  });
  try {
    for (let i = 0; i < 120; i++) {
      if ((await fetch(url + "/healthz").catch(() => null))?.ok) break;
      if (gateway.exitCode !== null) throw new Error("Gateway stopped");
      await wait(250);
    }
    const browser = await chromium.launch({
      executablePath,
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    });
    try {
      const context = await browser.newContext({
        userAgent:
          "Mozilla/5.0 (Linux; Android 14; Test Build/1; wv) AppleWebKit/537.36 Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36",
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
        isMobile: true,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      let connections = 0;
      let acknowledged = false;
      page.on("websocket", () => {
        connections++;
        acknowledged = false;
      });
      let audioPackets = 0;
      page.on("websocket", (ws) =>
        ws.on("framesent", ({ payload }) => {
          const message = JSON.parse(String(payload));
          if (message.t === "mic" && message.action === "audio") audioPackets++;
          if (message.t === "view") acknowledged = false;
          if (message.t === "view-ack") acknowledged = true;
        }),
      );
      async function waitForViewport() {
        for (let i = 0; i < 300; i++) {
          if (acknowledged) return;
          await wait(50);
        }
        throw new Error("Viewport acknowledgement timed out");
      }
      await page.goto(url);
      await page.locator("[name=password]").fill(password);
      await page.locator("button").tap();
      await page.locator('#connection-state[data-state="open"]').waitFor();
      await waitForViewport();
      const address = page.getByRole("textbox", { name: "Address" });
      // A refused connection should keep the session and allow another navigation.
      await address.fill("http://127.0.0.1:1/");
      await address.press("Enter");
      await page.locator("#navigation-error").waitFor();
      await address.fill(app);
      await address.press("Enter");
      const frame = page.frameLocator("#mirror-host iframe");
      await frame.locator("#japan").waitFor();
      assert.equal(await page.locator("#navigation-error").count(), 0);
      assert.equal(connections, 1);
      for (const [width, height] of [
        [1280, 800],
        // iPad Air landscape, portrait, and a narrow multitasking window.
        [1180, 820],
        [820, 1180],
        [375, 820],
        [960, 600],
        [640, 400],
        [390, 780],
      ] as const) {
        if (page.viewportSize()?.width !== width) acknowledged = false;
        await page.setViewportSize({ width, height });
        await waitForViewport();
        await page.waitForFunction(() => {
          const host = document.querySelector<HTMLElement>("#mirror-host")!;
          const target = host.querySelector("iframe");
          return (
            target?.contentDocument?.body.dataset.revision &&
            target.clientWidth === host.clientWidth &&
            target.clientHeight === host.clientHeight
          );
        });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        for (const target of [
          "#new-tab",
          "#pin-tab",
          ".tab-close",
          "#urlbar input",
          "#urlbar button",
          "#connection-state button",
          "#text-entry",
          ".session-tools > button:last-child",
        ]) {
          const box = await page.locator(target).first().boundingBox();
          assert(
            box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width,
            target,
          );
        }
        const place = [1280, 820, 960, 390].includes(width) ? "italy" : "japan";
        await frame.locator("#" + place).tap();
        await frame.locator("#" + place + '[aria-pressed="true"]').waitFor();
        console.log("Touch input confirmed at " + width + "×" + height);
      }

      await testHybrid(page, app);
      await testMicrophone(page, app, () => audioPackets);
      await testIme(page, app);
      await testTabPin(page, app, waitForViewport, inputResult.promise);
      await testDeviceApproval(browser, url, password);
    } finally {
      await browser.close();
    }
  } finally {
    fixture.close();
    gateway.kill("SIGTERM");
  }
}
main().catch((error) => {
  console.error(error);
  if (process.env.GITHUB_ACTIONS)
    console.error("::error::" + String(error).replaceAll("\n", "%0A").slice(0, 800));
  process.exitCode = 1;
});
