import assert from "node:assert/strict";
import type { Page } from "playwright";

// Emulate a canvas with no captureStream and a frame whose replay has no child nodes.
export const hybridFixture = `<!doctype html><title>Hybrid display test</title>
<style>body{margin:0;min-height:1800px}canvas,iframe{display:block;border:none;width:240px;height:120px}</style>
<canvas width="240" height="120"></canvas>
<p id="status">Selectable DOM text</p>
<iframe title="embedded" srcdoc="<body bgcolor='#0033ff'></body>"></iframe>
<script>
const canvas=document.querySelector('canvas');
Object.defineProperty(canvas,'captureStream',{value:undefined});
function fill(color){
 const ctx=canvas.getContext("2d");
 ctx.fillStyle=color;
 ctx.fillRect(0,0,240,120);
}
fill('#ff2200');
canvas.addEventListener('click',()=>{
 document.getElementById('status').textContent='Tap received';
 window.scrollTo(0,45);
 fill('#00ff00');
});
</script>`;

export async function testHybrid(page: Page, app: string) {
  const address = page.getByRole("textbox", { name: "Address" });
  await address.fill(app + "/hybrid");
  await address.press("Enter");
  const frame = page.frameLocator("#mirror-host iframe");
  await frame.getByText("Selectable DOM text").waitFor();
  const canvas = frame.locator("canvas");
  const target = await canvas.elementHandle();
  const hybrid = page.getByRole("button", { name: "Use hybrid view" });
  await hybrid.tap();
  async function waitForPaint(channel: number) {
    await page.waitForFunction((channel) => {
      const doc = document.querySelector<HTMLIFrameElement>("#mirror-host iframe")?.contentDocument;
      const color = doc
        ?.querySelector("canvas")
        ?.getContext("2d")
        ?.getImageData(120, 80, 1, 1).data;
      const embedded = doc
        ?.querySelector("iframe")
        ?.contentDocument?.querySelector("canvas")
        ?.getContext("2d")
        ?.getImageData(120, 80, 1, 1).data;
      return (
        color &&
        embedded &&
        color[channel]! > 220 &&
        color[1 - channel]! < 60 &&
        embedded[2]! > 220 &&
        embedded[0]! < 60
      );
    }, channel);
  }
  await waitForPaint(0);
  assert.equal(await hybrid.getAttribute("data-surfaces"), "2");
  await frame.locator("#status").selectText();
  assert.equal(
    await target.evaluate((el) => el.ownerDocument.getSelection()?.toString()),
    "Selectable DOM text",
  );
  await canvas.tap();
  await frame.getByText("Tap received").waitFor();
  await waitForPaint(1);
  await page.getByRole("button", { name: "Use DOM view" }).tap();
  await page.locator('[aria-label="Use DOM view"][aria-pressed="true"]').waitFor();
  assert(await target.evaluate((el) => el.isConnected));
  assert.equal(await frame.frameLocator("iframe").locator("canvas").count(), 0);
  console.log("Hybrid canvas, empty iframe, scrolling, local selection and touch checked");
}
