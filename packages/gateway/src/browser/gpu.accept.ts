/** The unsafe switch is limited to this offline, synthetic software-adapter test. */
import assert from "node:assert/strict";
import { launch } from "puppeteer-core";
import { checkHostGpu } from "./gpu";

const browser = await launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  headless: true,
  pipe: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=swiftshader", "--disable-background-networking"],
});
try {
  const pages = await browser.pages();
  const report = await checkHostGpu(browser);
  console.log("Synthetic WebGPU adapter", report);
  assert.equal(report.status, "software");
  assert.deepEqual(await browser.pages(), pages);
  assert.equal(browser.browserContexts().length, 1);
} finally {
  await browser.close();
}
