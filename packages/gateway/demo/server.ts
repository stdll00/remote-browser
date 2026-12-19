/** Single-fixture development server. No navigation, remote debugging or eval routes. */
import { encodeMsg, type Down } from "@mirror/protocol";
import Fastify from "fastify";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAgentLink } from "../src/browser/agentlink";
import { callAgentBridge } from "../src/browser/bridge";
import { injectAgent } from "../src/browser/inject";
import { launchBrowser, type BrowserHandle } from "../src/browser/launch";
import { createViewportAgreement } from "../src/hub/viewport";
import { createInputRelay } from "../src/input/relay";
import { registerViewerStatic } from "../src/serving";
import { createTabLifecycle, type TabLifecycle } from "../src/session/tabs";
import type { TargetRef } from "../src/types";
import { createWsServer, matchesViewerOrigin } from "../src/ws/server";

export async function startDemo(port = 0, previewHost?: string) {
  const profile = await mkdtemp(join(tmpdir(), "postcard-demo-"));
  const app = Fastify({ forceCloseConnections: true });
  let browser: BrowserHandle | undefined;
  let stop = async () => {};
  const hosts = new Set<string>();
  if (previewHost) hosts.add(previewHost);
  const close = async () => {
    await stop();
    await browser?.close();
    await app.close();
    await rm(profile, { recursive: true, force: true });
  };
  try {
    const dist = fileURLToPath(new URL("../../../scripts/out/demo", import.meta.url));
    if (!(await registerViewerStatic(app, dist))) throw new Error("Run pnpm demo:build first");
    const fixture = await readFile(new URL("postcard.html", import.meta.url), "utf8");
    app.get("/postcard", (_, reply) => reply.type("text/html").send(fixture));
    browser = await launchBrowser({
      userDataDir: profile,
      executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
      headful: false,
    });
    const session = await wire(browser);
    stop = session.stop;
    await app.listen({ port, host: previewHost ? "0.0.0.0" : "127.0.0.1" });
    const addr = app.server.address();
    if (!addr || typeof addr === "string") throw new Error("Missing demo port");
    hosts.add("127.0.0.1:" + addr.port);
    hosts.add("localhost:" + addr.port);
    const url = "http://127.0.0.1:" + addr.port;
    await session.open(url + "/postcard");
    return { url, close };
  } catch (error) {
    await close();
    throw error;
  }

  async function wire(chrome: BrowserHandle) {
    const agent = createAgentLink(chrome);
    const page = await new Promise<TargetRef>((resolve) =>
      chrome.onAttached((target) => {
        if (target.type === "page") resolve(target);
      }),
    );
    const sid = page.sessionId;
    await injectAgent(chrome, page);
    let tabs: TabLifecycle | undefined;
    const sessionFor = (tab: string) => (tab === page.targetId ? sid : undefined);
    const viewport = createViewportAgreement({
      send: chrome.send,
      sessionFor,
      hubFor: (tab) => tabs?.hubFor(tab),
      isDriver: () => true,
    });
    const relay = createInputRelay({
      agentLink: agent,
      send: chrome.send,
      sessionFor,
      isDriver: () => true,
      callBridge: (session, method, args) => callAgentBridge(chrome, session, method, args),
      allowsInput: (viewer, tab) => viewport.gate.allowsInput(viewer, tab),
      noteInput: (tab) => tabs?.hubFor(tab)?.noteInput(),
      viewportFor: (tab) => viewport.viewportFor(tab),
    });
    let busy = false;
    const ws = createWsServer({
      server: app.server,
      hubs: () => tabs?.hubs() ?? [],
      authorizeUpgrade({ headers }) {
        return (
          !busy &&
          hosts.has(headers.host ?? "") &&
          matchesViewerOrigin(headers) &&
          (headers.host !== previewHost || headers.origin === "https://" + previewHost)
        );
      },
      onConnection(viewer) {
        busy = true;
        const hello: Down = {
          t: "hello",
          viewerId: "demo",
          sessionId: "demo",
          role: "driver",
          serverTs: Date.now(),
        };
        viewer.send(hello, encodeMsg(hello));
      },
      onDisconnection() {
        busy = false;
        viewport.removeViewer("demo");
      },
      async onUp(_, msg) {
        if (!("tab" in msg) || msg.tab !== page.targetId) return;
        switch (msg.t) {
          case "view":
            if (msg.dpr === 1 && msg.w <= 1600 && msg.h <= 1100) viewport.handle("demo", msg);
            break;
          case "view-ack":
            if (viewport.handle("demo", msg)) await captureViewport(msg.epoch);
            break;
          case "resync-req":
            tabs?.hubFor(msg.tab)?.requestSnapshot("resync");
            break;
          case "ptr":
          case "text":
          case "key":
          case "ime":
          case "value":
          case "scroll":
            await relay("demo", msg);
        }
      },
    });
    tabs = createTabLifecycle({
      browser: chrome,
      agentLink: agent,
      sessionId: "demo",
      assetTokenKey: randomBytes(32),
      publish(msg) {
        if (msg.t === "snapshot") viewport.noteSnapshot(msg);
        ws.fanout.publish(msg);
      },
      onError: console.error,
    });

    // The reference feed is entirely independent of the DOM replay pipeline.
    const clients = new Set<ServerResponse>();
    const latest = new Map<string, string>();
    // A static page can stop producing screencast frames before the resize settles.
    // Seed each acknowledged viewport with a fresh capture at the negotiated size.
    let capturedEpoch = -1;
    async function captureViewport(epoch: number) {
      if (epoch <= capturedEpoch) return;
      capturedEpoch = epoch;
      const state = latest.get("state");
      const frame = (await chrome.send(sid, "Page.captureScreenshot", {
        format: "jpeg",
        quality: 91,
        fromSurface: true,
      })) as { data: string };
      if (capturedEpoch === epoch && latest.get("state") === state) publish("frame", frame.data);
    }
    function publish(event: string, data: string) {
      const packet = "event: " + event + "\ndata: " + data + "\n\n";
      latest.set(event, packet);
      for (const client of clients) {
        if (client.writableLength > 1024 * 1024) client.end();
        else client.write(packet);
      }
    }
    app.get("/reference", (request, reply) => {
      if (!hosts.has(request.headers.host ?? "")) return reply.code(403).send();

      const stream = reply.raw;
      reply.hijack();
      stream.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      });
      stream.write(": connected\n\n");
      clients.add(stream);
      for (const packet of latest.values()) stream.write(packet);
      stream.on("close", () => clients.delete(stream));
    });
    let loaded!: () => void;
    const ready = new Promise<void>((resolve) => (loaded = resolve));
    chrome.onSessionEvent("Runtime.bindingCalled", (session, event) => {
      if (session === sid && event.name === "reportPostcard") {
        publish("state", event.payload);
        loaded();
      }
    });
    chrome.onSessionEvent("Page.screencastFrame", (session, event) => {
      if (session !== sid) return;
      void chrome
        .send(sid, "Page.screencastFrameAck", { sessionId: event.sessionId })
        .catch(() => {});
      publish("frame", event.data);
    });
    return {
      async open(url: string) {
        await chrome.send(sid, "Runtime.enable");
        await chrome.send(sid, "Runtime.addBinding", { name: "reportPostcard" });
        await chrome.send(sid, "Page.navigate", { url });
        await Promise.race([
          ready,
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("Fixture load timeout")), 15000).unref(),
          ),
        ]);
        await chrome.send(sid, "Page.startScreencast", { format: "jpeg", quality: 91 });
      },
      async stop() {
        for (const client of clients) client.end();
        viewport.dispose();
        tabs?.dispose();
        await ws.close();
      },
    };
  }
}
