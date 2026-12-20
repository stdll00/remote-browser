import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page, Response } from "playwright";

// Public pages only. These checks never click links, focus forms or submit input on the sites.
const sites = [
  ["stsbot", "https://stdll00.github.io/Stsbot/", "Stsbot"],
  ["zenn", "https://zenn.dev/", "Zenn"],
  ["mozilla", "https://www.mozilla.org/ja/", "Mozilla"],
  ["yahoo", "https://www.yahoo.co.jp/", "Yahoo! JAPAN"],
  ["rakuten", "https://www.rakuten.co.jp/", "楽天市場"],
] as const;

async function waitForDocument(page: Page, title: string) {
  await page.waitForFunction((title) => {
    const host = document.querySelector<HTMLElement>("#mirror-host");
    const doc = host?.querySelector("iframe")?.contentDocument;
    return (
      host?.dataset.mirrorState === "live" &&
      doc?.title.includes(title) &&
      !!doc.body?.innerText.trim()
    );
  }, title);
}

export async function checkLiveViews(page: Page, output: string) {
  const selected = sites.filter(
    ([id]) => !process.env.P2_DIFF_FIXTURE || process.env.P2_DIFF_FIXTURE === id,
  );
  assert(selected.length, "Unknown live view fixture");
  await mkdir(output, { recursive: true });
  page.setDefaultTimeout(20_000);
  const results = [];
  for (const [id, url, title] of selected) {
    let step = "navigation";
    const errors: Record<number, number> = {};
    const countErrors = (response: Response) => {
      const status = response.status();
      if (status >= 400 && new URL(response.url()).pathname.startsWith("/s/")) {
        errors[status] = (errors[status] ?? 0) + 1;
      }
    };
    page.on("response", countErrors);
    try {
      const address = page.getByRole("textbox", { name: "Address" });
      await address.fill(url);
      await address.press("Enter");
      await waitForDocument(page, title);
      if (id === "stsbot") {
        step = "SVG symbols";
        await page.waitForFunction(() => {
          const doc =
            document.querySelector<HTMLIFrameElement>("#mirror-host iframe")?.contentDocument;
          return ["logo", "book"].every((name) => {
            const use = doc?.querySelector<SVGUseElement>(`use[href$="#${name}"]`);
            return use && use.getBBox().width > 0;
          });
        });
      }
      // A bounded window for lazy images and child frames, even on continuously updating sites.
      await page.waitForTimeout(4500);
      step = "stylesheet loading";
      await page.waitForFunction(() => {
        const doc =
          document.querySelector<HTMLIFrameElement>("#mirror-host iframe")?.contentDocument;
        if (!doc?.body || !doc.defaultView) return false;
        const links = doc.querySelectorAll<HTMLLinkElement>(
          'link[rel~="stylesheet"]:not([disabled])',
        );
        return [...links].every(
          (link) => link.sheet || (link.media && !doc.defaultView!.matchMedia(link.media).matches),
        );
      });
      step = "DOM capture";
      await page.screenshot({ path: join(output, id + "-dom.png") });
      step = "first pixel frame";
      await page.getByRole("button", { name: "Use pixel view" }).click();
      await page.locator("canvas.px-canvas").waitFor();
      await page.screenshot({ path: join(output, id + "-pixel.png") });
      step = "DOM restore";
      await page.getByRole("button", { name: "Use DOM view" }).click();
      await waitForDocument(page, title);
      step = "asset responses";
      assert.equal(Object.keys(errors).length, 0);
      step = "passed";
    } catch {
      process.exitCode = 1;
      const back = page.getByRole("button", { name: "Use DOM view" });
      if (await back.isVisible()) await back.click().catch(() => undefined);
    } finally {
      page.off("response", countErrors);
    }
    console.log(`Live view ${id}: ${step === "passed" ? "PASS" : "FAIL at " + step}`, errors);
    results.push({ id, url, step, errors });
  }
  await writeFile(join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
}
