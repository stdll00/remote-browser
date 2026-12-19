import {
  micOrigin,
  MIC_SAMPLE_RATE,
  MIC_FRAME_SAMPLES,
  type MicMessage,
  type Down,
} from "@mirror/protocol";

export interface MicrophoneStatus {
  stage: "off" | "pending" | "live";
  error?: string;
}
interface Capture {
  tab: string;
  stream: string;
  origin: string;
  context: AudioContext;
  input?: MediaStream;
  recorder?: AudioWorkletNode;
  ready?: boolean;
}

export function createViewerMicrophone(
  send: (msg: MicMessage) => void,
  update: (status: MicrophoneStatus) => void,
) {
  let current: Capture | undefined;
  let timer: number | undefined;
  function stop(error?: string) {
    const capture = current;
    if (!capture) return;
    current = undefined;
    window.clearTimeout(timer);
    capture.input?.getTracks().forEach((track) => track.stop());
    capture.recorder?.port.close();
    capture.recorder?.disconnect();
    void capture.context.close();
    send({ t: "mic", action: "stop", tab: capture.tab, stream: capture.stream });
    update({ stage: "off", error });
  }
  function resetTimeout() {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => stop("Microphone connection timed out."), 6000);
  }
  async function toggle(tab: string, origin: string) {
    if (current) return stop();
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.AudioWorkletNode ||
      !window.AudioContext ||
      !crypto.randomUUID
    ) {
      return update({
        stage: "off",
        error: "Microphone sharing requires HTTPS or localhost and a browser with AudioWorklet.",
      });
    }
    if (
      document.hidden ||
      !window.confirm(
        `Share your microphone with ${origin}?\n\nThis site can record or transmit your voice. Choose Stop mic to end sharing.`,
      )
    )
      return;
    const stream = crypto.randomUUID();
    try {
      const context = new AudioContext({ sampleRate: MIC_SAMPLE_RATE });
      const capture: Capture = { tab, stream, origin, context };
      current = capture;
      update({ stage: "pending" });
      void context.resume().catch(() => {
        if (current === capture) stop("Audio capture could not start.");
      });
      const input = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1 },
        video: false,
      });
      if (current !== capture) {
        input.getTracks().forEach((track) => track.stop());
        return;
      }
      capture.input = input;
      for (const track of input.getTracks())
        track.onended = () => {
          if (current === capture) stop();
        };
      await context.audioWorklet.addModule("/mic-processor.js");
      if (current !== capture) return;
      if (context.sampleRate !== MIC_SAMPLE_RATE) throw new Error("Unsupported sample rate");
      const recorder = new AudioWorkletNode(context, "remote-mic", {
        channelCount: 1,
        channelCountMode: "explicit",
        numberOfOutputs: 0,
        processorOptions: { frameSamples: MIC_FRAME_SAMPLES },
      });
      capture.recorder = recorder;
      recorder.onprocessorerror = () => {
        if (current === capture) stop("Microphone processing stopped.");
      };
      recorder.port.onmessage = ({ data }: MessageEvent<Uint8Array>) => {
        if (current !== capture || !capture.ready) return;
        send({ t: "mic", action: "audio", tab, stream, pcm: btoa(String.fromCharCode(...data)) });
      };
      context.createMediaStreamSource(input).connect(recorder);
      resetTimeout();
      send({ t: "mic", action: "start", tab, stream, origin });
    } catch (error) {
      const message =
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Microphone permission was denied."
          : "Microphone unavailable. Check the input device and browser permissions.";
      if (current?.stream === stream) stop(message);
      else if (!current && !(error instanceof DOMException && error.name === "NotAllowedError"))
        update({ stage: "off", error: message });
    }
  }
  const onHide = () => {
    if (document.hidden) stop();
  };
  const onLeave = () => stop();
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onLeave);
  return {
    toggle,
    stop,
    handle(msg: Down) {
      if (!current) return;
      if (msg.t === "mic-state" && msg.stream === current.stream) {
        if (msg.state !== "live")
          return stop(
            msg.state === "unavailable"
              ? "This page could not receive your microphone."
              : undefined,
          );
        if (!current.ready) update({ stage: "live" });
        current.ready = true;
        resetTimeout();
      }
      if (msg.t === "snapshot" && (msg.tab !== current.tab || msg.reason === "nav")) stop();
      if (msg.t === "chrome" && msg.tab === current.tab && micOrigin(msg.url) !== current.origin)
        stop();
      if (msg.t === "tabs" && !msg.tabs.some((tab) => tab.active && tab.id === current?.tab))
        stop();
    },
    dispose() {
      stop();
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
    },
  };
}
