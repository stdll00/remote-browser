import type { Down, SurfaceCrop, Up } from "@mirror/protocol";
import type { Replayer } from "@rrweb/replay";
import type { CanvasRtc } from "./canvas-rtc";

type Request = Extract<Up, { t: "surface" }>;
type Frame = Extract<Down, { t: "surface" }>;
type Surface = HTMLCanvasElement | HTMLVideoElement | HTMLIFrameElement;
type Paint = { draw(image: HTMLImageElement, crop: SurfaceCrop): void; restore(): void };

// Keep request ids distinct across a quick DOM → Hybrid toggle within the same replay epoch.
let nextRequest = 0;
const MAX_SURFACES = 4;
const FRAME_PERIOD_MS = 125;
const frameCanvases = new WeakSet<Element>();

interface Options {
  tab: string;
  epoch: number;
  replayer: Replayer;
  media?: CanvasRtc;
  send(message: Request): void;
  onCount(count: number): void;
}

// No overlay on the page. Keep rrweb's node, stacking context, scroll container and input path.
function draw(canvas: HTMLCanvasElement, image: HTMLImageElement, crop: SurfaceCrop) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.drawImage(image, crop.x * width, crop.y * height, crop.w * width, crop.h * height);
}

function paintFor(node: Surface, id: number, media?: CanvasRtc): Paint | null {
  if (node.tagName === "CANVAS") {
    const canvas = node as HTMLCanvasElement;
    const original = document.createElement("canvas");
    original.width = Math.min(canvas.width, 1280);
    original.height = Math.min(canvas.height, 720);
    original.getContext("2d")?.drawImage(canvas, 0, 0, original.width, original.height);
    return {
      draw: (image, crop) => draw(canvas, image, crop),
      restore() {
        if (!canvas.isConnected || media?.isLive(id)) return;
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
        ctx?.drawImage(original, 0, 0, canvas.width, canvas.height);
      },
    };
  }
  if (node.tagName === "IFRAME") {
    const doc = (node as HTMLIFrameElement).contentDocument;
    if (!doc?.body) return null;
    const canvas = doc.createElement("canvas");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none";
    canvas.width = Math.min(node.clientWidth, 1280);
    canvas.height = Math.min(node.clientHeight, 720);
    frameCanvases.add(canvas);
    doc.body.append(canvas);
    return { draw: (image, crop) => draw(canvas, image, crop), restore: () => canvas.remove() };
  }

  // Override only the picture. Keep src/srcObject, audio and the original element for recovery.
  const style = node.style;
  const previous = ["content", "object-fit"].map(
    (name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)] as const,
  );
  return {
    draw(image, crop) {
      let url = image.src;
      if (crop.w < 0.99 || crop.h < 0.99) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.min(node.clientWidth, 1280);
        canvas.height = Math.min(node.clientHeight, 720);
        draw(canvas, image, crop);
        url = canvas.toDataURL("image/jpeg", 0.8);
      }
      style.setProperty("content", 'url("' + url + '")', "important");
      style.setProperty("object-fit", "fill", "important");
      media?.setCovered?.(id, true);
    },
    restore() {
      for (const [name, value, priority] of previous) style.setProperty(name, value, priority);
      media?.setCovered?.(id, false);
    },
  };
}

function needsPicture(node: Surface) {
  if (node.tagName === "VIDEO") {
    const video = node as HTMLVideoElement;
    return !video.mediaKeys && (video.readyState < 2 || !!video.error);
  }
  if (node.tagName === "IFRAME") {
    const body = (node as HTMLIFrameElement).contentDocument?.body;
    // Never replace a working embedded app, even if the parent and child are cross-origin.
    return (
      !!body &&
      !body.textContent?.trim() &&
      Array.from(body.children).every(
        (child) => frameCanvases.has(child) || child.matches("script,style,noscript"),
      )
    );
  }
  return (node as HTMLCanvasElement).width > 0 && (node as HTMLCanvasElement).height > 0;
}

export function createHybridReplay(opts: Options) {
  const mirror = opts.replayer.getMirror();
  const painted = new Map<Surface, Paint>();
  let pending: { node: Surface; request: Request; start: number } | undefined;
  let cursor = 0;
  let stopped = false;
  const retryAt = new WeakMap<Surface, number>();
  let timer: ReturnType<typeof setTimeout>;

  function visibleArea(node: Surface) {
    const id = mirror.getId(node);
    if (!node.isConnected || id <= 0 || opts.media?.isLive(id) || !needsPicture(node)) return 0;
    const rect = node.getBoundingClientRect();
    const view = node.ownerDocument.defaultView;
    if (!view) return 0;
    const width = Math.min(rect.right, view.innerWidth) - Math.max(rect.left, 0);
    const height = Math.min(rect.bottom, view.innerHeight) - Math.max(rect.top, 0);
    return width >= 16 && height >= 16 ? width * height : 0;
  }

  function restore(node: Surface) {
    painted.get(node)?.restore();
    painted.delete(node);
  }

  function tick() {
    if (pending) restore(pending.node);
    pending = undefined;
    const doc = opts.replayer.iframe.contentDocument;
    const now = performance.now();
    const candidates =
      !doc || document.hidden
        ? []
        : Array.from(doc.querySelectorAll<Surface>("canvas,video,iframe"))
            .filter((node) => (retryAt.get(node) ?? 0) <= now)
            .map((node) => ({ node, area: visibleArea(node) }))
            .filter((item) => item.area > 0)
            .sort((a, b) => b.area - a.area)
            .slice(0, MAX_SURFACES)
            .map((item) => item.node);
    for (const node of painted.keys()) {
      if (!candidates.includes(node)) restore(node);
    }
    opts.onCount(painted.size);
    if (!candidates.length) {
      timer = setTimeout(tick, 400);
      return;
    }
    const node = candidates[cursor++ % candidates.length]!;
    const request: Request = {
      t: "surface",
      tab: opts.tab,
      epoch: opts.epoch,
      request: ++nextRequest,
      nodeId: mirror.getId(node),
    };
    pending = { node, request, start: performance.now() };
    timer = setTimeout(tick, 1500);
    opts.send(request);
  }
  timer = setTimeout(tick, 150);
  return {
    async receive(msg: Frame) {
      const flight = pending;
      if (
        !flight ||
        msg.tab !== opts.tab ||
        msg.epoch !== opts.epoch ||
        msg.request !== flight.request.request ||
        msg.nodeId !== flight.request.nodeId
      )
        return;
      const { node } = flight;
      try {
        if (!msg.data || !msg.crop) {
          restore(node);
          retryAt.set(node, performance.now() + 800);
          return;
        }
        const image = new Image();
        image.src = "data:image/jpeg;base64," + msg.data;
        await image.decode();
        if (
          stopped ||
          flight !== pending ||
          document.hidden ||
          !visibleArea(node) ||
          mirror.getNode(msg.nodeId) !== node
        )
          return;
        const paint = painted.get(node) ?? paintFor(node, msg.nodeId, opts.media);
        if (!paint) return;
        painted.set(node, paint);
        paint.draw(image, msg.crop);
        opts.onCount(painted.size);
      } catch {
        // A bad frame or a removed child document must not trigger a full-page resync.
      } finally {
        if (!stopped && pending === flight) {
          pending = undefined;
          clearTimeout(timer);
          timer = setTimeout(
            tick,
            Math.max(0, FRAME_PERIOD_MS - (performance.now() - flight.start)),
          );
        }
      }
    },
    dispose() {
      stopped = true;
      clearTimeout(timer);
      pending = undefined;
      for (const paint of painted.values()) paint.restore();
      painted.clear();
      opts.onCount(0);
    },
  };
}
