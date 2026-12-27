import assert from "node:assert/strict";
import type { Page } from "playwright";

// The viewer replays markup without executing the page's script. The reported
// focus and visibility therefore come from the browser running on the host.
export const pinFixture = `<!doctype html>
<title>Tab focus test</title>
<h1 id="focus">Checking host</h1>
<button id="popup" style="padding:15px" onclick="window.open('/other', '_blank')">Open popup</button>
<button id="input" style="position:fixed;inset:40% 15%;width:70%;height:20%"
  onclick="this.textContent='Input received ' + document.visibilityState + ' ' + document.hasFocus();
    fetch('/pin-result?' + encodeURIComponent(this.textContent))">Test input</button>
<script>
  const statusNode = document.querySelector('#focus');
  let popupReady = false;
  window.addEventListener('message', event => {
    if (event.origin === location.origin && event.data === 'ready') {
      popupReady = true;
      report();
    }
  });
  function report() {
    const state = (popupReady ? 'popup ' : '') + document.visibilityState + ' ' + document.hasFocus();
    if (statusNode.textContent !== state) statusNode.textContent = state;
  }
  document.addEventListener('visibilitychange', report);
  window.addEventListener('focus', report);
  window.addEventListener('blur', report);
  report();
</script>`;

export async function testTabPin(
  page: Page,
  app: string,
  waitForViewport: () => Promise<void>,
  inputResult: Promise<string>,
) {
  const frame = page.frameLocator("#mirror-host iframe");
  const pin = page.locator("#pin-tab");
  const pinned = page.locator('#pin-tab[aria-pressed="true"]');
  const address = page.getByRole("textbox", { name: "Address" });
  // Pin a non-first tab so a reconnect cannot pass by falling back to the first hub.
  await page.locator("#new-tab").tap();
  await page.locator('.browser-tab:nth-child(2)[data-active="true"]').waitFor();
  await address.fill(app + "/pin");
  await address.press("Enter");
  await frame.locator("#focus").waitFor();
  await waitForViewport();
  await pin.tap();
  await pinned.waitFor();
  assert.equal(await page.getByRole("tab").count(), 1);
  assert.equal(await page.locator(".tab-close, #new-tab").count(), 0);

  await frame.locator("#popup").tap();
  await frame.getByText("popup visible true", { exact: true }).waitFor();

  await page.getByRole("button", { name: "Reload", exact: true }).tap();
  await frame.getByText("visible true", { exact: true }).waitFor();
  assert(await page.evaluate(() => localStorage.getItem("remote-browser-pin")));
  await page.reload();
  await pinned.waitFor();
  await frame.getByText("visible true", { exact: true }).waitFor();
  assert.equal(await address.inputValue(), app + "/pin");
  await waitForViewport();
  // An independent PC connects to the same gateway and session.
  const pc = await page
    .context()
    .browser()!
    .newPage({
      storageState: { cookies: await page.context().cookies(), origins: [] },
      viewport: { width: 1280, height: 800 },
    });
  pc.setDefaultTimeout(15000);
  try {
    await pc.goto(page.url());
    await pc.getByRole("button", { name: "In use" }).waitFor();
    assert.equal(await pc.getByRole("tab").count(), 3);
    assert.equal(await pc.locator("#pin-tab").isDisabled(), true);
    await pc.getByRole("tab").first().click();
    const pcFrame = pc.frameLocator("#mirror-host iframe");
    await pcFrame.locator("#japan").waitFor();
    await pc.getByRole("textbox", { name: "Address" }).fill(app + "/ime");
    await pc.getByRole("textbox", { name: "Address" }).press("Enter");
    await pcFrame.locator("#observed").waitFor();
    await frame.getByText("visible true", { exact: true }).waitFor();
    assert.equal(await address.inputValue(), app + "/pin");
    await page.getByRole("button", { name: "Use pixel view" }).tap();
    await page.locator("canvas.px-canvas").waitFor();
    await page.reload();
    await pinned.waitFor();
    await page.locator("canvas.px-canvas").waitFor();
    await waitForViewport();

    // Tap the live canvas center, independent of the old DOM replay's layout.
    // Wait for the host to acknowledge input before changing rendering modes.
    await page.locator("canvas.px-canvas").tap();
    const result = await Promise.race([
      inputResult,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Host did not receive the pixel tap")), 10000).unref(),
      ),
    ]);
    assert.equal(result, "Input received visible true");
    await page.getByRole("button", { name: "Use DOM view" }).tap();
    await frame.getByText("Input received visible true", { exact: true }).waitFor();
    await pcFrame.locator("#observed").waitFor();
    assert.equal(await pc.getByRole("textbox", { name: "Address" }).inputValue(), app + "/ime");
    await pin.tap();
    await page.locator(".browser-tab:nth-child(3)").waitFor();
    await frame.locator("#observed").waitFor();
    assert.equal(await address.inputValue(), app + "/ime");
    assert.equal(await page.evaluate(() => localStorage.getItem("remote-browser-pin")), null);
    assert.equal(
      await page.locator(".browser-tab:first-child").getAttribute("data-active"),
      "true",
    );

    // With the PC already in control, pin the current page from Android.
    // The PC must be able to create a new tab and navigate immediately.
    await pin.tap();
    await pinned.waitFor();
    await pc.getByRole("button", { name: "In use" }).waitFor();
    await pc.locator("#new-tab").click();
    await pc.locator('.browser-tab:nth-child(4)[data-active="true"]').waitFor();
    await pc.getByRole("textbox", { name: "Address" }).fill(app);
    await pc.getByRole("textbox", { name: "Address" }).press("Enter");
    await pcFrame.locator("#japan").waitFor();
    await frame.locator("#observed").waitFor();

    // Reopening a device with a stale preference must not pin a different page.
    const gateway = page.url();
    await page.goto("about:blank");
    await pc.locator(".browser-tab:first-child .tab-close").click();
    await pc.locator(".browser-tab:nth-child(4)").waitFor({ state: "detached" });
    await page.goto(gateway);
    await page.locator('#pin-tab[aria-pressed="false"]').waitFor();
    await frame.locator("#japan").waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("remote-browser-pin")), null);

    // Android is now following the PC. Neither a refusal nor a handoff should
    // require a reconnect. The new driver must actually operate the shared page.
    const identities = () =>
      page
        .locator("#presence-chrome li")
        .evaluateAll((entries) => entries.map((entry) => entry.getAttribute("data-viewer-id")));
    const initial = await identities();
    assert.equal(initial.length, 2);
    const request = page.getByRole("button", { name: "Request control" });
    await request.tap();
    await page.getByText("Waiting for approval…").waitFor();
    await pc.getByRole("button", { name: "Decline" }).click();
    await page.getByText("Declined", { exact: true }).waitFor();
    assert(await address.isDisabled());
    await request.tap();
    await pc.getByRole("button", { name: "Give control" }).click();
    await page.locator('#presence-chrome[data-viewer-role="driver"]').waitFor();
    await pc.locator('#presence-chrome[data-viewer-role="follower"]').waitFor();
    await waitForViewport();
    await frame.locator("#italy").tap();
    await pcFrame.locator('#italy[aria-pressed="true"]').waitFor();
    assert.deepEqual(await identities(), initial);
    console.log("Control declined, retried and granted without reconnecting either viewer");
  } finally {
    await pc.close();
  }
  console.log("Pinned device kept focus and pixel input while the PC navigated a different tab");
}
