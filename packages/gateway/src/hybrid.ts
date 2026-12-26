import { encodeMsg, type Down, type SurfaceBox, type Up } from "@mirror/protocol";
import type { TabHub } from "./hub/tabhub";
import type { AgentLink, CdpSend } from "./types";
import type { ViewerConn } from "./ws/viewerconn";

type Request = Extract<Up, { t: "surface" }>;
type Viewer = Pick<ViewerConn, "send" | "isStalled">;
interface HybridOptions {
  agent: Pick<AgentLink, "sendCmd">;
  send: CdpSend;
  sessionFor(tab: string): string | undefined;
  hubFor(tab: string): Pick<TabHub, "mode" | "epoch" | "viewport"> | undefined;
  allowed(viewerId: string, tab: string): boolean;
}

export function surfaceClip(data: unknown, viewport: NonNullable<TabHub["viewport"]>) {
  if (!data || typeof data !== "object") return null;
  const { x, y, w, h, scrollX, scrollY } = data as SurfaceBox;
  if (
    ![x, y, w, h, scrollX, scrollY].every(Number.isFinite) ||
    w < 16 ||
    h < 16 ||
    w > 16384 ||
    h > 16384 ||
    Math.abs(scrollX) > 34_000_000 ||
    Math.abs(scrollY) > 34_000_000
  )
    return null;
  const left = Math.ceil(Math.max(0, x, -scrollX));
  const top = Math.ceil(Math.max(0, y, -scrollY));
  const width = Math.floor(Math.min(viewport.w, x + w)) - left;
  const height = Math.floor(Math.min(viewport.h, y + h)) - top;
  if (width < 16 || height < 16) return null;
  return {
    clip: {
      x: left + scrollX,
      y: top + scrollY,
      width,
      height,
      scale: Math.min(1, 1280 / width, 720 / height) / Math.max(1, viewport.dpr),
    },
    crop: { x: (left - x) / w, y: (top - y) / h, w: width / w, h: height / h },
  };
}

// One in-flight screenshot per connection. Never cache, broadcast or replay a crop on join.
export function createHybridCapture(options: HybridOptions) {
  const limits = new WeakMap<Viewer, { busy: boolean; next: number }>();
  return async (viewer: Viewer, viewerId: string, msg: Request) => {
    const { tab, epoch, request, nodeId } = msg;
    if (
      typeof tab !== "string" ||
      ![epoch, request, nodeId].every((n) => Number.isSafeInteger(n) && n > 0)
    )
      return;
    const hub = options.hubFor(tab);
    const session = options.sessionFor(tab);
    const viewport = hub?.viewport;
    if (!hub || !session || !viewport) return;
    const allowed = () =>
      !viewer.isStalled &&
      options.allowed(viewerId, tab) &&
      options.hubFor(tab) === hub &&
      options.sessionFor(tab) === session &&
      hub.epoch === epoch &&
      hub.mode === "dom" &&
      hub.viewport === viewport;
    const limit = limits.get(viewer) ?? { busy: false, next: 0 };
    if (limit.busy || limit.next > Date.now() || !allowed()) return;
    limit.busy = true;
    limit.next = Date.now() + 90;
    limits.set(viewer, limit);
    const measure = async () => {
      const result = await options.agent.sendCmd(tab, { cmd: "surface", nodeId });
      return result.ok ? surfaceClip(result.data, viewport) : null;
    };
    const response: Extract<Down, { t: "surface" }> = { t: "surface", tab, epoch, request, nodeId };
    try {
      const region = await measure();
      if (!region || !allowed()) return;
      const frame = (await options.send(session, "Page.captureScreenshot", {
        format: "jpeg",
        quality: 70,
        captureBeyondViewport: false,
        clip: region.clip,
      })) as { data: string };
      if (!allowed() || typeof frame.data !== "string" || frame.data.length > 2_000_000) return;
      // Scroll, layout and navigation can change while the compositor is capturing.
      const current = await measure();
      if (!current || JSON.stringify(current) !== JSON.stringify(region)) return;
      response.data = frame.data;
      response.crop = region.crop;
    } catch {
      // Unsupported compositor or a detached node. Keep the DOM usable.
    } finally {
      limit.busy = false;
      if (allowed()) viewer.send(response, () => encodeMsg(response));
    }
  };
}
