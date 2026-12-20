import assert from "node:assert/strict";
import type { Page } from "playwright";

export const imeFixture = `<!doctype html><meta charset="utf-8"><title>IME relay</title>
<input aria-label="Search" type="search" maxlength="3" style="font:22px system-ui">
<p id="observed">Empty</p>
<script>
const field=document.querySelector('input');
field.addEventListener('input',()=>{document.querySelector('#observed').textContent=field.value || 'Empty'});
</script>`;

export async function testIme(page: Page, app: string) {
  const address = page.getByRole("textbox", { name: "Address" });
  await address.fill(app + "/ime");
  await address.press("Enter");
  const frame = page.frameLocator("#mirror-host iframe");
  const field = frame.locator("input[type=search]");
  await field.waitFor();
  const confirmed = page.locator('#text-status[data-state="confirmed"]');
  const unconfirmed = page.locator('#text-status[data-state="unconfirmed"]');
  const open = page.locator("#text-entry");
  const draft = page.locator("#text-draft");
  const submit = page.getByRole("button", { name: "Send text" });
  const cancel = page.getByRole("button", { name: "Cancel", exact: true });

  await open.tap();
  await draft.fill("未送信");
  await submit.tap();
  await unconfirmed.waitFor();
  assert.equal(await draft.inputValue(), "未送信");
  await cancel.tap();
  await page.locator("#text-status").waitFor({ state: "detached" });

  await field.tap();
  await page.waitForFunction(() =>
    document
      .querySelector<HTMLIFrameElement>("#mirror-host iframe")
      ?.contentDocument?.activeElement?.matches("input[type=search]"),
  );
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.imeSetComposition", {
      text: "とうきょう",
      selectionStart: 5,
      selectionEnd: 5,
    });
    await page.waitForTimeout(850);
    assert.equal(await frame.locator("#observed").innerText(), "Empty");
    await session.send("Input.insertText", { text: "東京" });
    await confirmed.waitFor();
    await frame.getByText("東京", { exact: true }).waitFor();
    assert.equal(await field.inputValue(), "東京");

    await page.getByRole("button", { name: "Use pixel view" }).tap();
    await page.locator("canvas.px-canvas").waitFor();
    await open.tap();
    await draft.fill("駅");
    assert.equal(await page.locator("#text-status").count(), 0);
    await submit.tap();
    await draft.waitFor({ state: "detached" });
    await confirmed.waitFor();
    await open.tap();
    await draft.fill("前");
    await submit.tap();
    await unconfirmed.waitFor();
    assert.equal(await draft.inputValue(), "前");
    await cancel.tap();
    await page.getByRole("button", { name: "Use DOM view" }).tap();
    await frame.getByText("東京駅", { exact: true }).waitFor();

    // A reload reuses the same tab, origin and URL, but has a different form.
    await open.tap();
    await draft.fill("未送信");
    await page.getByRole("button", { name: "Reload", exact: true }).tap();
    await frame.getByText("Empty", { exact: true }).waitFor();
    assert.equal(await draft.count(), 0, "Previous document's draft survived a reload");
    await open.tap();
    assert.equal(await draft.inputValue(), "");
    await draft.fill("別ページ");
    await submit.tap();
    await unconfirmed.waitFor();
    await address.fill(app);
    await address.press("Enter");
    await frame.locator("#japan").waitFor();
    assert.equal(await draft.count(), 0, "Old field's draft leaked to the next page");
    assert.equal(
      await page.locator("#text-status").count(),
      0,
      "Old receipt leaked to the next page",
    );
    console.log(
      "IME commit and pixel text checked against host input, missing focus and maxlength",
    );
  } finally {
    await session.detach();
  }
}
