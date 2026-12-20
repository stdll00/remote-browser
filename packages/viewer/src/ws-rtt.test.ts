import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createServerClock } from "./clock";
import { connectGateway, RTT_INTERVAL_MS } from "./ws";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function fakeSocket() {
  const sent: unknown[] = [];
  return {
    sent,
    readyState: 1,
    onopen: null as (() => void) | null,
    onmessage: null as ((event: { data: unknown }) => void) | null,
    onclose: null as (() => void) | null,
    send: (data: string) => sent.push(JSON.parse(data)),
    close: () => {},
    pong(id: number, sentTs: number, serverTs: number) {
      this.onmessage?.({ data: JSON.stringify({ t: "pong", id, sentTs, serverTs }) });
    },
  };
}

it("measures past the initial snapshot cost before the first viewport, then resumes periodic probes", () => {
  let now = 1_000;
  const clock = createServerClock({ now: () => now });
  const socket = fakeSocket();
  const gateway = connectGateway(
    "ws://example.test/ws",
    (message) => {
      if (message.t === "pong") clock.observeServerTime(message.serverTs, now);
    },
    {
      now: () => now,
      onRttSample: clock.observeRtt,
      socketFactory: () => socket,
    },
  );

  socket.onopen?.();
  expect(socket.sent).toEqual([{ t: "ping", id: 1, sentTs: 1_000 }]);
  expect(clock.liveBufferMs()).toBe(300);

  // A socket message queued behind the initial DOM rebuild overestimates RTT.
  now = 1_120;
  socket.pong(1, 1_000, 1_001);
  expect(socket.sent).toHaveLength(1);
  now += 50;
  vi.advanceTimersByTime(50);
  expect(socket.sent[1]).toEqual({ t: "ping", id: 2, sentTs: 1_170 });
  expect(clock.liveBufferMs()).toBe(170);
  now = 1_172;
  socket.pong(2, 1_170, 1_171);
  expect(clock.liveBufferMs()).toBe(52);
  expect(clock.estimatedServerNow()).toBe(now);
  expect(clock.liveBaseline()).toBe(now - 52);

  vi.advanceTimersByTime(RTT_INTERVAL_MS - 50 - 1);
  expect(socket.sent).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(socket.sent[2]).toEqual({ t: "ping", id: 3, sentTs: now });
  socket.pong(3, now, now);
  expect(socket.sent).toHaveLength(3);
  gateway.close();
  vi.advanceTimersByTime(RTT_INTERVAL_MS);
  expect(socket.sent).toHaveLength(3);
});

it("keeps the safe buffer with a lost probe or high latency and ignores unmatched replies", () => {
  const socket = fakeSocket();
  const clock = createServerClock();
  const sample = vi.fn(clock.observeRtt);
  const gateway = connectGateway("ws://example.test/ws", () => {}, {
    onRttSample: sample,
    socketFactory: () => socket,
  });
  const start = Date.now();
  socket.onopen?.();
  socket.pong(99, start, start);
  socket.pong(1, start + 1, start);
  expect(socket.sent).toHaveLength(1);
  vi.advanceTimersByTime(RTT_INTERVAL_MS);
  socket.pong(1, start, start);
  expect(sample).not.toHaveBeenCalled();
  expect(clock.liveBufferMs()).toBe(300);
  vi.advanceTimersByTime(400);
  socket.pong(2, start + RTT_INTERVAL_MS, Date.now());
  expect(sample).toHaveBeenCalledWith(400);
  expect(clock.liveBufferMs()).toBe(300);
  expect(socket.sent).toHaveLength(2);
  gateway.close();
});

it("restarts the probe pair on reconnect and ignores replies on the old socket", () => {
  const first = fakeSocket();
  const second = fakeSocket();
  const sockets = [first, second];
  const sample = vi.fn();
  const gateway = connectGateway("ws://example.test/ws", () => {}, {
    now: () => 1_000,
    socketFactory: () => sockets.shift()!,
    reconnectDelayMs: 25,
    onRttSample: sample,
  });
  first.onopen?.();
  first.pong(1, 1_000, 1_000);
  first.onclose?.();
  vi.advanceTimersByTime(25);
  second.onopen?.();
  expect(second.sent).toEqual([{ t: "ping", id: 2, sentTs: 1_000 }]);
  first.pong(1, 1_000, 1_000);
  expect(sample).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(25);
  expect(second.sent).toHaveLength(1);
  second.pong(2, 1_000, 1_000);
  vi.advanceTimersByTime(50);
  expect(second.sent[1]).toEqual({ t: "ping", id: 3, sentTs: 1_000 });
  gateway.close();
});
