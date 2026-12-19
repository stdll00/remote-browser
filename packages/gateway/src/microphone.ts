import {
  micOrigin,
  MIC_FRAME_SAMPLES,
  MIC_SAMPLE_RATE,
  type Down,
  type MicMessage,
} from "@mirror/protocol";

type MicState = Extract<Down, { t: "mic-state" }>;
interface Destination {
  session: string;
  document: string;
  url: string;
}
interface Options {
  destination(tab: string): Destination | undefined;
  isDriver(viewer: string): boolean;
  deliver(session: string, message: MicMessage): Promise<boolean>;
  notify(viewer: string, state: MicState): void;
}
interface Capture extends Destination {
  viewer: string;
  stream: string;
  tab: string;
  ready: boolean;
  pending: number;
  next: number;
  heartbeat: number;
}

export function createMicrophoneRelay(options: Options) {
  let active: Capture | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  function state(viewer: string, stream: string, state: MicState["state"]) {
    options.notify(viewer, { t: "mic-state", stream, state });
  }
  function stop(reason: "unavailable" | "stopped" = "stopped") {
    const previous = active;
    if (!previous) return;
    active = undefined;
    clearTimeout(timeout);
    const { viewer, session, stream, tab } = previous;
    void options.deliver(session, { t: "mic", action: "stop", tab, stream }).catch(() => {});
    state(viewer, stream, reason);
  }
  async function forward(capture: Capture, msg: MicMessage) {
    ++capture.pending;
    const ok = await options.deliver(capture.session, msg).catch(() => false);
    --capture.pending;
    if (active !== capture) return;
    if (!ok) return stop("unavailable");
    clearTimeout(timeout);
    timeout = setTimeout(() => stop("unavailable"), 5000);
    const now = performance.now();
    if (!capture.ready || now >= capture.heartbeat) {
      capture.ready = true;
      capture.heartbeat = now + 1000;
      state(capture.viewer, capture.stream, "live");
    }
  }
  return {
    stop,
    removeViewer(viewer: string) {
      if (active?.viewer === viewer) stop();
    },
    removeSession(session: string) {
      if (active?.session === session) stop();
    },
    async handle(viewer: string, msg: MicMessage) {
      const { tab, stream } = msg;
      if (
        !options.isDriver(viewer) ||
        typeof tab !== "string" ||
        typeof stream !== "string" ||
        !/^[a-zA-Z0-9-]{1,64}$/.test(stream)
      )
        return;
      const target = options.destination(tab);
      if (msg.action === "start") {
        if (
          active ||
          !target ||
          typeof msg.origin !== "string" ||
          micOrigin(target.url) !== msg.origin
        ) {
          return state(viewer, stream, "unavailable");
        }
        active = {
          ...target,
          tab,
          stream,
          viewer,
          ready: false,
          pending: 0,
          next: 0,
          heartbeat: 0,
        };
        timeout = setTimeout(() => stop("unavailable"), 5000);
        return forward(active, { t: "mic", action: "start", tab, stream, origin: msg.origin });
      }
      if (!active || active.stream !== stream || active.tab !== tab || active.viewer !== viewer)
        return;
      if (msg.action === "stop") return stop();
      if (
        !target ||
        target.session !== active.session ||
        target.document !== active.document ||
        target.url !== active.url
      )
        return stop();
      if (
        !active.ready ||
        msg.action !== "audio" ||
        typeof msg.pcm !== "string" ||
        msg.pcm.length !== (MIC_FRAME_SAMPLES * 2 * 4) / 3 ||
        !/^[a-zA-Z0-9+/]+$/.test(msg.pcm)
      )
        return;
      // Bound work even when a client floods the socket or the renderer stops responding.
      const now = performance.now();
      if (active.pending >= 4 || active.next > now + 160) return;
      active.next = Math.max(now, active.next) + (MIC_FRAME_SAMPLES * 1000) / MIC_SAMPLE_RATE;
      return forward(active, { t: "mic", action: "audio", tab, stream, pcm: msg.pcm });
    },
  };
}
