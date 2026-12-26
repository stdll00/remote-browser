import { describe, expect, it, vi } from "vitest";
import type { Down, Up } from "@mirror/protocol";
import { createHybridCapture, surfaceClip } from "./hybrid";

const view = { w: 800, h: 600, dpr: 2 };
const box = { x: 40, y: 30, w: 320, h: 180, scrollX: 0, scrollY: 220 };
const request = {
  t: "surface",
  tab: "one",
  nodeId: 123,
  request: 1,
  epoch: 3,
} as const satisfies Up;

function fixture() {
  const hub = { epoch: 3, viewport: view, mode: "dom" as "dom" | "px" };
  const allowed = vi.fn(() => true);
  const send = vi.fn(async () => ({ data: "aGk=" }));
  const agent = { sendCmd: vi.fn(async () => ({ ok: true, reqId: 1, data: box })) };
  const viewer = { isStalled: false, send: vi.fn((_message: Down) => true) };
  const capture = createHybridCapture({
    hubFor: () => hub,
    sessionFor: () => "s1",
    agent,
    allowed,
    send,
  });
  return {
    hub,
    allowed,
    send,
    agent,
    viewer,
    run: (msg: Extract<Up, { t: "surface" }> = request) => capture(viewer, "driver", msg),
  };
}

describe("hybrid region capture", () => {
  it("clips to the visible content box before adding document scroll", () => {
    expect(surfaceClip({ ...box, y: -45 }, view)).toEqual({
      clip: { x: 40, y: 220, width: 320, height: 135, scale: 0.5 },
      crop: { x: 0, y: 0.25, w: 1, h: 0.75 },
    });
    for (const bad of [
      null,
      {},
      { ...box, x: Infinity },
      { ...box, scrollX: NaN },
      { ...box, y: -200 },
      { ...box, x: 799 },
      { ...box, w: 1e8 },
    ]) {
      expect(surfaceClip(bad, view)).toBeNull();
    }
  });
  it("uses only the measured region and does not overlap or queue captures", async () => {
    const h = fixture();
    await Promise.all([h.run(), h.run()]);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.send).toHaveBeenCalledWith(
      "s1",
      "Page.captureScreenshot",
      expect.objectContaining({
        captureBeyondViewport: false,
        clip: { x: 40, y: 250, width: 320, height: 180, scale: 0.5 },
      }),
    );
    expect(h.viewer.send.mock.calls[0]?.[0]).toEqual({
      ...request,
      data: "aGk=",
      crop: { x: 0, y: 0, w: 1, h: 1 },
    });
  });
  it("rejects untrusted request fields, stale epochs, pixel tabs and stalled viewers", async () => {
    const h = fixture();
    for (const bad of [{ epoch: 1 }, { nodeId: -1 }, { nodeId: NaN }, { request: 0 }])
      await h.run({ ...request, ...bad });
    h.hub.mode = "px";
    await h.run();
    h.hub.mode = "dom";
    h.viewer.isStalled = true;
    await h.run();
    expect(h.agent.sendCmd).not.toHaveBeenCalled();
    expect(h.viewer.send).not.toHaveBeenCalled();
  });
  it("drops a screenshot after control is transferred or navigation starts", async () => {
    for (const transfer of [true, false]) {
      const h = fixture();
      h.send.mockImplementation(async () => {
        if (transfer) h.allowed.mockReturnValue(false);
        else h.hub.epoch++;
        return { data: "hidden" };
      });
      await h.run();
      expect(h.send).toHaveBeenCalledOnce();
      expect(h.viewer.send).not.toHaveBeenCalled();
    }
  });
  it("never paints an intervening scroll or an ineligible node", async () => {
    const h = fixture();
    h.agent.sendCmd.mockResolvedValueOnce({ ok: true, reqId: 1, data: { ...box, scrollY: 0 } });
    await h.run();
    expect(h.viewer.send.mock.calls[0]?.[0]).toEqual(request);
    const blocked = fixture();
    blocked.agent.sendCmd.mockResolvedValueOnce({ ok: false, reqId: 1, data: box });
    await blocked.run();
    expect(blocked.send).not.toHaveBeenCalled();
    expect(blocked.viewer.send.mock.calls[0]?.[0]).toEqual(request);
  });
});
