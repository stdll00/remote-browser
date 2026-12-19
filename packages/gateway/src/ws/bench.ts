/** CPU-only gateway benchmark. No network, compression or browser scheduling. */
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { EventType, type eventWithTime } from "@mirror/protocol";
import { TabHub } from "../hub/tabhub";
import { Fanout } from "./server";
import { ViewerConn, STALL_BYTES } from "./viewerconn";

const EVENTS = 2_000;
const BATCH = 20;
const SAMPLES = 31;
const events: eventWithTime[] = Array.from({ length: EVENTS }, (_, i) => ({
  type: EventType.Custom,
  timestamp: i + 3,
  data: { tag: "bench", payload: `${i}:ミラー🙂${"x".repeat(512)}` },
}));

function measure(viewers: number, stalled: boolean) {
  const hub = new TabHub({ sessionId: "bench", tabId: "tab" });
  hub.ingest({ kind: "hello", docId: 1, isTop: true, url: "about:blank", ts: 0 });
  hub.ingest({
    kind: "rrweb",
    docId: 1,
    e: {
      type: EventType.Meta,
      timestamp: 1,
      data: { width: 1280, height: 720, href: "about:blank" },
    },
  });
  hub.ingest({
    kind: "rrweb",
    docId: 1,
    e: {
      type: EventType.FullSnapshot,
      timestamp: 2,
      data: { node: { type: 0, id: 1, childNodes: [] }, initialOffset: { top: 0, left: 0 } },
    },
  });
  const fanout = new Fanout();
  let sends = 0;
  let bytes = 0;
  for (let i = 0; i < viewers; i++) {
    const socket = {
      readyState: 1,
      bufferedAmount: stalled ? STALL_BYTES + 1 : 0,
      send(data: string) {
        sends++;
        bytes += Buffer.byteLength(data);
      },
    };
    fanout.addViewer(new ViewerConn(socket, () => hub.joinPayload()));
  }
  sends = bytes = 0;
  const start = performance.now();
  for (let i = 0; i < EVENTS; i++) {
    const messages = hub.ingest({ kind: "rrweb", docId: 1, e: events[i]! });
    for (const message of messages) fanout.publish(message);
    if ((i + 1) % BATCH === 0) fanout.flushAll();
  }
  const ms = performance.now() - start;
  fanout.close();
  assert.equal(hub.deltas.length, EVENTS);
  assert.equal(sends, stalled ? 0 : (viewers * EVENTS) / BATCH);
  assert.equal(bytes > 0, !stalled && viewers > 0);
  return { ms, sends, bytes };
}

console.log(
  `Node ${process.version}, ${EVENTS} events/sample, batches of ${BATCH}, ${SAMPLES} samples`,
);
for (const [viewers, stalled] of [
  [0, false],
  [1, false],
  [8, false],
  [8, true],
] as const) {
  for (let i = 0; i < 6; i++) measure(viewers, stalled);
  const samples = Array.from({ length: SAMPLES }, () => measure(viewers, stalled)).sort(
    (a, b) => a.ms - b.ms,
  );
  const percentile = (p: number) => samples[Math.ceil(SAMPLES * p) - 1]!.ms.toFixed(2);
  const { sends, bytes } = samples[0]!;
  console.log(
    JSON.stringify({
      viewers,
      stalled,
      p50_ms: +percentile(0.5),
      p95_ms: +percentile(0.95),
      sends,
      bytes,
    }),
  );
}
