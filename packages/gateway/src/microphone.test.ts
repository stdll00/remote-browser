import { afterEach, expect, it, vi } from "vitest";
import { createMicrophoneRelay } from "./microphone";
import type { MicMessage } from "@mirror/protocol";

const base = { t: "mic", stream: "stream-1", tab: "tab-1" } as const;
const start = { ...base, action: "start", origin: "https://voice.example" } as const;
const frame = { ...base, action: "audio", pcm: "A".repeat(2560) } as const;
function setup() {
  const target = { session: "session-1", document: "doc-1", url: start.origin + "/app" };
  const notify = vi.fn();
  const deliver = vi.fn(async (_session: string, _message: MicMessage) => true);
  const relay = createMicrophoneRelay({
    isDriver: (viewer) => viewer === "driver",
    destination: (tab) => (tab === base.tab ? target : undefined),
    notify,
    deliver,
  });
  return { relay, notify, deliver, target, send: (msg: MicMessage) => relay.handle("driver", msg) };
}
afterEach(() => vi.useRealTimers());

it("limits sharing to the driver and the exact active secure origin", async () => {
  const { relay, send, deliver, target } = setup();
  await relay.handle("viewer", start);
  await send(frame);
  await send({ ...start, tab: "old" });
  await send({ ...start, origin: "https://other.example" });
  target.url = "http://voice.example";
  await send({ ...start, origin: target.url });
  expect(deliver).not.toHaveBeenCalled();
});

it("delivers only valid live frames, strips extra fields and pins the document across reloads", async () => {
  const { relay, send, deliver, notify, target } = setup();
  await send(start);
  expect(notify).toHaveBeenCalledWith("driver", {
    t: "mic-state",
    stream: base.stream,
    state: "live",
  });
  await relay.handle("viewer", frame);
  await send({ ...frame, pcm: "!".repeat(2560) });
  await send({ ...frame, pcm: frame.pcm + "A" });
  await send({ ...frame, stream: "old" });
  await send({ ...frame, tab: "old" });
  expect(deliver).toHaveBeenCalledTimes(1);
  await send({ ...frame, extra: "discard" } as MicMessage);
  expect(deliver).toHaveBeenLastCalledWith("session-1", frame);
  target.document = "doc-2";
  await send(frame);
  expect(deliver).toHaveBeenLastCalledWith("session-1", { ...base, action: "stop" });
  await send(frame);
  expect(deliver).toHaveBeenCalledTimes(3);
});

it("cannot reactivate a removed viewer when the bridge acknowledges a late start", async () => {
  const { relay, send, deliver, notify } = setup();
  let done!: (ok: boolean) => void;
  deliver.mockReturnValueOnce(
    new Promise((resolve) => {
      done = resolve;
    }),
  );
  const pending = send(start);
  relay.removeViewer("driver");
  done(true);
  await pending;
  await send(frame);
  expect(deliver).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledWith("driver", expect.objectContaining({ state: "stopped" }));
});

it("limits bursts and expires stalled inputs without broadcasting any audio", async () => {
  vi.useFakeTimers();
  const { send, deliver, notify } = setup();
  await send(start);
  for (let i = 0; i < 30; i++) await send(frame);
  expect(deliver.mock.calls.length).toBeLessThanOrEqual(6);
  vi.advanceTimersByTime(5001);
  expect(deliver).toHaveBeenLastCalledWith("session-1", { ...base, action: "stop" });
  expect(notify).toHaveBeenLastCalledWith("driver", {
    t: "mic-state",
    stream: base.stream,
    state: "unavailable",
  });
});
