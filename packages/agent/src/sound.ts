import { SOUND_FRAME_SAMPLES, MIC_SAMPLE_RATE } from "@mirror/protocol";

type Playable = HTMLMediaElement & { captureStream?(): MediaStream };
interface Input {
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  captured?: MediaStream;
  track: MediaStreamTrack;
  url: string;
}

// Only tap playing media in the current document. Never request a device, capture
// system output or take ownership of tracks supplied by the site (e.g. calls).
export function captureSound(send: (pcm: string) => void, unavailable: () => void) {
  const context = new AudioContext({ sampleRate: MIC_SAMPLE_RATE, latencyHint: "interactive" });
  const inputs = new Map<Playable, Input>();
  // Runs on third-party pages, including those whose CSP disallows blob worklets.
  // The output channel stays silent. The site's native playback remains untouched.
  const processor = context.createScriptProcessor(SOUND_FRAME_SAMPLES, 1, 1);
  processor.connect(context.destination);
  let stopped = false;
  processor.onaudioprocess = ({ inputBuffer }) => {
    if (stopped || !inputs.size) return;
    const samples = inputBuffer.getChannelData(0);
    const bytes = new Uint8Array(samples.length * 2);
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32767);
      peak = Math.max(peak, Math.abs(s));
      bytes[i * 2] = s;
      bytes[i * 2 + 1] = s >> 8;
    }
    if (peak) send(btoa(String.fromCharCode(...bytes)));
  };
  const detach = (element: Playable) => {
    const input = inputs.get(element);
    if (!input) return;
    input.source.disconnect();
    input.gain.disconnect();
    input.captured?.getTracks().forEach((t) => t.stop());
    inputs.delete(element);
  };
  const refresh = (element: Playable) => {
    if (
      !element.isConnected ||
      element.paused ||
      element.ended ||
      element.muted ||
      element.volume === 0 ||
      element.mediaKeys ||
      element.readyState < 2
    ) {
      detach(element);
      return;
    }
    const existing = inputs.get(element);
    const remote = element.srcObject instanceof MediaStream ? element.srcObject : undefined;
    if (existing) {
      if (
        existing.track.readyState === "live" &&
        (remote
          ? remote.getAudioTracks().includes(existing.track)
          : !!existing.captured && existing.url === element.currentSrc)
      ) {
        existing.gain.gain.value = element.volume;
        return;
      }
      detach(element);
    }
    let captured: MediaStream | undefined;
    try {
      if (!remote) captured = element.captureStream?.();
      const track = (remote ?? captured)?.getAudioTracks().find((t) => t.readyState === "live");
      if (!track || inputs.size >= 16) return;
      const source = context.createMediaStreamSource(new MediaStream([track]));
      const gain = context.createGain();
      gain.gain.value = element.volume;
      source.connect(gain).connect(processor);
      inputs.set(element, { source, gain, track, captured, url: element.currentSrc });
    } catch {
      // Protected and cross-origin media may reject capture.
    } finally {
      if (!inputs.has(element)) captured?.getTracks().forEach((t) => t.stop());
    }
  };
  // The remote context may predate the user's first interaction with the
  // host page. Resume in its actual input event, not just in the viewer.
  const wake = () => {
    if (context.state === "suspended")
      void context.resume().catch(() => {
        if (!stopped) unavailable();
      });
  };
  const triggers = ["pointerdown", "pointerup", "keydown", "click", "playing"];
  for (const event of triggers) document.addEventListener(event, wake, true);
  const events = ["playing", "volumechange", "pause", "ended", "emptied", "encrypted"];
  const update = (e: Event) => {
    if (e.target instanceof HTMLMediaElement) refresh(e.target);
  };
  for (const name of events) document.addEventListener(name, update, true);
  // A live MediaStream can replace tracks without another playing event.
  const scan = () => {
    for (const element of inputs.keys()) if (!element.isConnected) detach(element);
    document.querySelectorAll<HTMLMediaElement>("video,audio").forEach(refresh);
  };
  scan();
  const timer = window.setInterval(scan, 700);
  wake();
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timer);
    for (const event of triggers) document.removeEventListener(event, wake, true);
    for (const name of events) document.removeEventListener(name, update, true);
    window.removeEventListener("pagehide", stop);
    for (const element of inputs.keys()) detach(element);
    processor.onaudioprocess = null;
    processor.disconnect();
    void context.close();
  };
  window.addEventListener("pagehide", stop);
  return stop;
}
