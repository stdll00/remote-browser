/** First isolated click on a fresh viewer connection. No resize or RTT warm-up. */
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { startDemo } from "../packages/gateway/demo/server";

async function firstClick(page: Page, url: string) {
  page.setDefaultTimeout(15_000);
  await page.goto(url);
  await page.locator("#sync[data-match=true]").waitFor();
  const frame = page.frameLocator("#mirror-host iframe");
  const before = await frame.locator("body").getAttribute("data-night");
  assert(before === "true" || before === "false");
  await frame.locator("#night").click();
  await frame.locator('body[data-night="' + (before === "false") + '"]').waitFor();
  await page.waitForFunction(() => document.querySelector("#latency")?.textContent !== "—");
  const ms = Number(await page.locator("#latency").innerText());
  assert(Number.isFinite(ms));
  return ms;
}

async function main() {
  const runs = Number(process.env.RUNS ?? 9);
  assert(Number.isSafeInteger(runs) && runs > 0, "RUNS must be a positive integer");
  const demo = await startDemo();
  try {
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
    });
    try {
      const samples: number[] = [];
      for (let i = 0; i < runs; i++) {
        const page = await browser.newPage({ viewport: { width: 1200, height: 810 } });
        try {
          samples.push(await firstClick(page, demo.url));
        } finally {
          await page.close();
        }
      }
      const sorted = [...samples].sort((a, b) => a - b);
      const median = (sorted[Math.floor((runs - 1) / 2)]! + sorted[Math.floor(runs / 2)]!) / 2;
      console.log(JSON.stringify({ metric: "first-click-to-mirror", unit: "ms", samples, median }));
    } finally {
      await browser.close();
    }
  } finally {
    await demo.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
