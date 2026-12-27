import type { Page } from "playwright";
import assert from "node:assert/strict";

// This code runs on the host. Only the viewer process has a synthetic microphone.
export const micFixture = `<!doctype html><title>Input test</title>
<button id="listen">Listen</button><p id="result">Ready</p>
<script>
const result = document.querySelector('#result');
const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
document.querySelector('#listen').onclick = async () => {
  try {
    result.textContent = "Opening";
    const context = new AudioContext();
    await context.resume();
    result.textContent = "Capturing";
    const stream = await capture({audio:true});
    const track = stream.getAudioTracks()[0];
    // A call can attach a remote audio-only stream after the page and mic are live.
    const incoming = context.createMediaStreamDestination();
    const tone = context.createOscillator();
    tone.connect(incoming);
    tone.start();
    const audio = document.createElement("audio");
    audio.srcObject = incoming.stream;
    document.body.append(audio);
    await audio.play();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    result.textContent = 'Listening';
    const poll = setInterval(() => {
      if (track.readyState === 'ended') {
        clearInterval(poll);
        result.textContent = 'Stopped';
        context.close();
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      if (Math.max(...samples) > 0.01 && result.textContent !== 'Signal') result.textContent = 'Signal';
    }, 50);
  } catch (e) { result.textContent = e.name; }
};
</script>`;

export async function testMicrophone(page: Page, app: string, count: () => number) {
  const address = page.getByRole("textbox", { name: "Address" });
  await address.fill(app + "/mic");
  await address.press("Enter");
  const frame = page.frameLocator("#mirror-host iframe");
  await frame.locator("#listen").waitFor();
  const button = page.locator("#mic");
  page.once("dialog", (dialog) => dialog.dismiss());
  await button.tap();
  assert.equal(count(), 0);

  // Revalidate the viewer document while keeping the remote app open. Sharing
  // must start only after fresh consent and still deliver audio to the host.
  // The new connection cannot deliver a tap until it acknowledges its viewport.
  const ready = page.waitForEvent("websocket").then(async (socket) => {
    await socket.waitForEvent(
      "framesent",
      ({ payload }) => JSON.parse(String(payload)).t === "view-ack",
    );
    return socket;
  });
  const [socket] = await Promise.all([ready, page.reload()]);
  await frame.locator("#listen").waitFor();
  assert.equal(await button.getAttribute("aria-pressed"), "false");

  async function share() {
    const prompt = page.waitForEvent("dialog");
    const click = button.tap();
    const dialog = await prompt;
    assert(dialog.message().includes(app));
    await dialog.accept();
    await click;
    await page.getByRole("button", { name: /Stop mic/ }).waitFor();
  }
  await page.evaluate(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      const data = this.buffer?.getChannelData(0);
      if (
        this.context.state === "running" &&
        data?.length === 1024 &&
        data.some((v) => Math.abs(v) > 0.01)
      )
        document.documentElement.dataset.heard = "yes";
      start.apply(this, args);
    };
  });
  await share();
  // "Stop mic" confirms the start command. A subsequent live heartbeat
  // confirms the host has accepted audio from this connection.
  await socket.waitForEvent("framereceived", ({ payload }) => {
    const message = JSON.parse(String(payload));
    return message.t === "mic-state" && message.state === "live";
  });
  assert(count() > 0);
  const sound = page.locator("#sound");
  await sound.tap();
  await frame.locator("#listen").tap();
  try {
    await frame.getByText("Signal", { exact: true }).waitFor({ timeout: 7000 });
  } catch (error) {
    console.error(
      "Host status",
      await frame.locator("#result").innerText(),
      "Viewer",
      await button.innerText(),
      count(),
    );
    throw error;
  }
  await page.locator("html[data-heard=yes]").waitFor({ timeout: 7000 });
  await sound.tap();
  assert.equal(await sound.getAttribute("aria-pressed"), "false");
  assert.equal(await button.getAttribute("aria-pressed"), "true");
  await button.tap();
  await frame.getByText("Stopped", { exact: true }).waitFor();
  const packets = count();
  assert(packets > 0);
  await page.waitForTimeout(200);
  assert.equal(count(), packets);
  await share();
  await page.getByRole("button", { name: "Reload" }).tap();
  await page.getByRole("button", { name: "Share mic" }).waitFor();
  await frame.getByText("Ready", { exact: true }).waitFor();
  console.log(
    "Microphone consent and signal after viewer reload, track stop and navigation cleanup confirmed",
  );
}
