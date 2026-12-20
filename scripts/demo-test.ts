/** Exercise the same split view a reader sees. Only --record requires ffmpeg. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium, type Page, type Locator } from "playwright";
import { startDemo } from "../packages/gateway/demo/server";

const record = process.argv.includes("--record");

async function capture(page: Page) {
  // Headless Chrome does not capture the hardware cursor. Follow real mouse events
  // in both documents so the recording still shows where the user clicked.
  await page.evaluate(() => {
    const pointer = document.createElement("div");
    pointer.style.cssText =
      "position:fixed;top:0;left:0;pointer-events:none;z-index:9999;transform:translate(-100px,-100px)";
    pointer.innerHTML =
      '<svg width="30" height="32" viewBox="0 0 30 32"><path d="M2 2L4 26L10 20L16 30L21 27L15 17L25 16Z" fill="#131524" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>';
    document.body.appendChild(pointer);
    const iframe = document.querySelector("iframe")!;
    for (const doc of [document, iframe.contentDocument!]) {
      doc.addEventListener(
        "mousemove",
        (event) => {
          const offset = doc === document ? { x: 0, y: 0 } : iframe.getBoundingClientRect();
          pointer.style.transform =
            "translate(" +
            (offset.x + event.clientX - 2) +
            "px," +
            (offset.y + event.clientY - 2) +
            "px)";
        },
        true,
      );
      doc.addEventListener(
        "mousedown",
        () => {
          pointer.animate([{ scale: 0.7 }, { scale: 1 }], { duration: 240 });
        },
        true,
      );
    }
  });
  const cdp = await page.context().newCDPSession(page);
  const frames: { time: number; png: Buffer }[] = [];
  cdp.on("Page.screencastFrame", (event) => {
    void cdp.send("Page.screencastFrameAck", { sessionId: event.sessionId });
    frames.push({ time: event.metadata.timestamp!, png: Buffer.from(event.data, "base64") });
  });
  await cdp.send("Page.startScreencast", { format: "png" });
  return async () => {
    await cdp.send("Page.stopScreencast");
    assert(frames.length > 10, "No screencast frames");
    // Sample by compositor timestamps, preserving pauses and real input latency.
    const fps = 12;
    const images: Buffer[] = [];
    let index = 0;
    for (let t = frames[0]!.time; t < frames.at(-1)!.time + 1; t += 1 / fps) {
      while (index + 1 < frames.length && frames[index + 1]!.time <= t) index++;
      images.push(frames[index]!.png);
    }
    return () => {
      execFileSync(
        "ffmpeg",
        [
          "-loglevel",
          "error",
          "-y",
          "-f",
          "image2pipe",
          "-framerate",
          String(fps),
          "-vcodec",
          "png",
          "-i",
          "-",
          "-filter_complex",
          "scale=1080:-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
          "-loop",
          "0",
          "assets/live-comparison.gif",
        ],
        { input: Buffer.concat(images) },
      );
      console.log("Recorded " + (images.length / fps).toFixed(1) + " seconds");
    };
  };
}

async function comparePixels(page: Page) {
  // Compare rendered panes, allowing JPEG compression and subpixel antialiasing.
  const panes = await Promise.all(
    ["#mirror-host", "#reference"].map(async (selector) =>
      (await page.locator(selector).screenshot()).toString("base64"),
    ),
  );
  const error = await page.evaluate(async (images) => {
    const [left, right] = await Promise.all(
      images.map(async (data) => {
        const img = new Image();
        img.src = "data:image/png;base64," + data;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      }),
    );
    if (!left || !right || left.length !== right.length) return Infinity;
    let diff = 0;
    for (let i = 0; i < left.length; i++) if (i % 4 !== 3) diff += Math.abs(left[i]! - right[i]!);
    return diff / (left.length * 0.75);
  }, panes);
  console.log("Mean absolute RGB difference:", error.toFixed(2));
  assert(error < 8, "Mirror and reference pixels differ");
}

async function exercise(page: Page, url: string) {
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => console.error(error));
  await page.goto(url);
  const frame = page.frameLocator("#mirror-host iframe");
  const synced = () => page.locator("#sync[data-match=true]").waitFor();
  await synced();
  // The local gateway answers the opening ping before its debounced viewport
  // snapshot. A later resize could otherwise hide a missing startup measurement.
  assert.notEqual(await page.locator("#rtt").innerText(), "—");
  const sameSize = () =>
    page.waitForFunction(() => {
      const image = document.querySelector<HTMLImageElement>("#reference")!;
      const mirror = document.querySelector("#mirror-host")!;
      return (
        image.naturalWidth === mirror.clientWidth && image.naturalHeight === mirror.clientHeight
      );
    });
  await sameSize();
  if (!record) {
    await page.setViewportSize({ width: 1150, height: 780 });
    await sameSize();
    await synced();
    await page.setViewportSize({ width: 1200, height: 810 });
    await sameSize();
    await synced();
  }
  await comparePixels(page);

  const stop = record ? await capture(page) : null;
  const pause = async (ms: number) => {
    if (record) await page.waitForTimeout(ms);
  };
  const move = async (target: Locator) => {
    if (!record) return;
    const rect = (await target.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, { steps: 14 });
    await pause(130);
  };
  await pause(600);
  const title = frame.getByRole("heading", { name: "Mount Fuji" });
  await move(title);
  await title.click({ clickCount: 3 });
  const selection = await title.evaluate((node) =>
    node.ownerDocument.getSelection()?.toString().trim(),
  );
  assert.equal(selection, "Mount Fuji");
  await pause(850);

  const input = frame.getByRole("textbox");
  await move(input);
  await input.click();
  const caption = "Wish you were here!";
  await page.keyboard.type(caption, { delay: record ? 82 : 35 });
  await frame.locator("article p").getByText(caption, { exact: true }).waitFor();
  await synced();
  await pause(550);

  const stamp = frame.locator("#stamp");
  await move(stamp);
  await stamp.click();
  await frame.locator("#stampArt").waitFor();
  await synced();
  await pause(450);

  const delay = page.locator('[data-ms="800"]');
  await move(delay);
  await delay.click();
  const night = frame.locator("#night");
  await move(night);
  await night.click();
  await page.locator("#sync[data-match=false]").waitFor();
  await frame.locator("#moon").waitFor();
  await synced();
  assert(Number(await page.locator("#latency").innerText()) >= 800);
  await comparePixels(page);
  await pause(450);

  const normal = page.locator('[data-ms="0"]');
  await move(normal);
  await normal.click();
  const run = page.locator("#run");
  await move(run);
  await run.click();
  await page.locator("#result[data-pass=true]").waitFor();
  await synced();
  const encode = await stop?.();
  await comparePixels(page);
  const file = page.waitForEvent("download");
  await page.locator("#export").click();
  const json = await readFile((await (await file).path())!, "utf8");
  assert(!json.includes(caption));
  const samples = JSON.parse(json);
  console.log(samples);
  assert.equal(samples.length, 7);
  assert(samples.every((sample: { passed: boolean }) => sample.passed));
  encode?.();
}

async function main() {
  const demo = await startDemo();
  try {
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 810 } });
      await exercise(page, demo.url);
    } finally {
      await browser.close();
    }
  } finally {
    await demo.close();
  }
}
main().catch((error) => {
  if (process.env.GITHUB_ACTIONS)
    console.error(
      "::error::" +
        String(error.stack ?? error)
          .slice(0, 900)
          .replaceAll("\n", "%0A"),
    );
  console.error(error);
  process.exitCode = 1;
});
