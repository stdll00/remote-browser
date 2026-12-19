import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium, type Page } from "playwright";

async function verify(host: Page, client: Page, expected = "WebRTC connected") {
  for (const page of [host, client]) {
    await page.getByText(expected, { exact: true }).waitFor({ timeout: 25000 });
    await page.locator("#rtt").getByText("ms RTT").waitFor();
  }
  const remote = host.frameLocator("#app");
  const local = client.frameLocator("#app");
  assert.equal(await local.locator("script").count(), 0);
  await local.locator("#italy").click();
  await remote.getByRole("heading", { name: "Capri" }).waitFor();
  await local.getByRole("heading", { name: "Capri" }).waitFor();
  await remote.locator("#stamp").click();
  await local.locator("#stampArt").waitFor();
  await local.locator("input").fill("Via WebRTC");
  await remote.getByText("Via WebRTC", { exact: true }).waitFor();
  await local.getByText("Via WebRTC", { exact: true }).waitFor();
  console.log("Two-way updates confirmed", await client.locator("#rtt").innerText());
  await host.locator("#stop").click();
  await client.getByText("Disconnected", { exact: true }).waitFor();
}

async function main() {
  const server = createServer(async (req, res) => {
    const path = req.url === "/" ? "/index.html" : (req.url ?? "");
    if (
      !["/index.html", "/peer.js", "/style.css", "/postcard.html", "/mirror.html"].includes(path)
    ) {
      res.writeHead(404).end();
      return;
    }
    const type = path.endsWith(".js")
      ? "text/javascript"
      : path.endsWith(".css")
        ? "text/css"
        : "text/html";
    res
      .writeHead(200, { "Content-Type": type + ";charset=utf-8" })
      .end(await readFile("scripts/out/pages" + path));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  const url = "http://127.0.0.1:" + address.port;
  const launch = () =>
    chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome" });
  const a = await launch();
  try {
    const host = await a.newPage();
    host.context().setDefaultTimeout(10000);
    host.context().on("page", (p) => p.on("pageerror", console.error));
    host.on("pageerror", console.error);
    await host.goto(url);
    const popup = host.waitForEvent("popup");
    await host.locator("#pair").click();
    const tab = await popup;
    if (process.argv.includes("--local-only")) {
      await verify(host, tab, "Local tabs · no WebRTC");
      return;
    }
    await verify(host, tab);
    await tab.close();
    await host.goto(url);
    const b = await launch();
    try {
      const client = await b.newPage();
      client.setDefaultTimeout(10000);
      await client.goto(url);
      await host.locator("#host").click();
      await client.locator("#join").click();
      for (const [from, to] of [
        [host, client],
        [client, host],
      ] as const) {
        await from.locator("#outbox:not([hidden])").waitFor();
        const code = await from.locator("#output").inputValue();
        await to.locator("#input").fill(code);
        await to.locator("#apply").click();
      }
      await verify(host, client);
    } finally {
      await b.close();
    }
  } finally {
    await a.close();
    server.close();
  }
}
main().catch((error) => {
  console.error(error);
  if (process.env.GITHUB_ACTIONS)
    console.error("::error::" + String(error).replaceAll("\n", "%0A").slice(0, 800));
  process.exitCode = 1;
});
