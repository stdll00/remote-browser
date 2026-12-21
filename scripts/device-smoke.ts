import assert from "node:assert/strict";
import type { Browser } from "playwright";

export async function testDeviceApproval(browser: Browser, url: string, password: string) {
  const display = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await browser.newPage({
    viewport: { width: 390, height: 780 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    await display.goto(url);
    await display.getByRole("link", { name: "Sign in with another device" }).tap();
    await display.getByRole("button", { name: "Show my code" }).tap();
    const code = await display.locator("output").innerText();
    assert.match(code, /^\d{4} \d{4}$/);
    assert.equal(await display.locator("#address").innerText(), url + "/gate/approve");
    await phone.goto(url + "/gate/approve");
    await phone.locator("[name=password]").fill(password);
    await phone.getByRole("button", { name: "Enter" }).tap();
    await phone.locator("[name=code]").fill(code);
    for (const page of [display, phone])
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await phone.getByRole("button", { name: "Approve full access" }).tap();
    await phone.getByText("Device approved", { exact: true }).waitFor();
    await display.locator('#connection-state[data-state="open"]').waitFor({ timeout: 15000 });
    console.log("Paired a touch display from a separate phone context");
  } finally {
    await phone.close();
    await display.close();
  }
}
