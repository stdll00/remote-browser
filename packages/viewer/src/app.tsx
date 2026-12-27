/** Viewer shell layout. */
import { TextEntry } from "./chrome/text-entry";
import { createTextDelivery, type Delivery } from "./input/delivery";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AgentMsg, Down, HostGpu, eventWithTime, TabId } from "@mirror/protocol";
import { EventType, micOrigin } from "@mirror/protocol";
import { createMirror, type Mirror } from "./mirror";
import { attachMirrorInput } from "./input";
import { EventPipeline } from "./pipeline";
import { createEchoFilter } from "./pipeline/echo";
import { createScrollFilter } from "./pipeline/scroll";
import { createRebuildRestoreHooks } from "./rebuild-restore";
import { TabStrip } from "./chrome/tabstrip";
import { UrlBar } from "./chrome/urlbar";
import { Presence, type DriverRequest } from "./chrome/presence";
import { ClipboardPrompt } from "./chrome/clipboard";
import {
  dismissDownload,
  DownloadTray,
  type DownloadEntry,
  updateDownloads,
} from "./chrome/downloads";
import { createPxView, type PxView } from "./pxview";
import { HudLayer } from "./hud";
import { createServerClock, DEFAULT_LIVE_BUFFER_MS } from "./clock";
import { createResyncController, type ResyncTabState, RESYNC_WINDOW_MS } from "./resync";
import { connectGateway, type GatewayConnectionState, type GatewaySocket } from "./ws";
import { createSoundOutput } from "./media/sound";
import { createViewerMicrophone, type MicrophoneStatus } from "./microphone";
import { createFileUploadRelay } from "./uploads";
import "@rrweb/replay/dist/style.css";
import "./app.css";

// Android Back destroys the WebView. Persist only the opaque target ID in
// the app, and keep independent browser windows isolated on desktop.
function devicePin(next?: string | null): string | null {
  try {
    const storage = /; wv\)/.test(navigator.userAgent) ? localStorage : sessionStorage;
    const key = "remote-browser-pin";
    if (next === null) storage.removeItem(key);
    else if (next) storage.setItem(key, next);
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function gatewayUrl(): string {
  const url = new URL("/ws", window.location.href);
  url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const pin = devicePin();
  if (pin) url.searchParams.set("pin", pin);
  return url.href;
}

function configuredResyncWindowMs(): number {
  const raw = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_P2_RESYNC_WINDOW_MS;
  if (raw === undefined || raw === "") return RESYNC_WINDOW_MS;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : RESYNC_WINDOW_MS;
}

async function replayFixture(path: string, mirror: Mirror): Promise<void> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`fixture request failed: ${response.status}`);
  const messages = (await response.json()) as AgentMsg[];
  const events = messages.flatMap((message): eventWithTime[] =>
    message.kind === "rrweb" ? [message.e] : [],
  );
  const snapshotEnd = events.findIndex((event) => event.type === EventType.FullSnapshot);
  if (snapshotEnd < 0) throw new Error("fixture has no FullSnapshot");
  const tab = "fixture-tab";
  mirror.handle({
    t: "snapshot",
    tab,
    epoch: 1,
    seq: snapshotEnd + 1,
    data: events.slice(0, snapshotEnd + 1),
  });
  const tail = events.slice(snapshotEnd + 1);
  if (tail.length > 0) {
    mirror.handle({
      t: "delta",
      tab,
      epoch: 1,
      seq: snapshotEnd + 2,
      data: tail,
    });
  }
}

export function App() {
  const soundRef = useRef<ReturnType<typeof createSoundOutput> | null>(null);
  const [soundState, setSoundState] = useState<"off" | "on" | "error">("off");
  const micRef = useRef<ReturnType<typeof createViewerMicrophone> | null>(null);
  const [micStatus, setMicStatus] = useState<MicrophoneStatus>({ stage: "off" });
  const hostRef = useRef<HTMLElement>(null);
  const socketRef = useRef<GatewaySocket | null>(null);
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const textDelivery = useMemo(
    () => createTextDelivery((message) => socketRef.current?.send(message), setDelivery),
    [],
  );
  const mirrorRef = useRef<Mirror | null>(null);
  const pxViewRef = useRef<PxView | null>(null);
  const dismissedDownloadIdsRef = useRef(new Set<string>());
  const [connection, setConnection] = useState<GatewayConnectionState>("connecting");
  const [activeTab, setActiveTab] = useState<TabId | null>(null);
  const [tabs, setTabs] = useState<Extract<Down, { t: "tabs" }>["tabs"]>([]);
  const [hybridTabs, setHybridTabs] = useState<Set<TabId>>(new Set());
  const [surfaceCount, setSurfaceCount] = useState(0);
  const [modeByTab, setModeByTab] = useState<Record<TabId, "dom" | "px" | undefined>>({});
  const [resyncByTab, setResyncByTab] = useState<Record<TabId, ResyncTabState | undefined>>({});
  const [gpu, setGpu] = useState<HostGpu>();
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [bufferMs, setBufferMs] = useState(DEFAULT_LIVE_BUFFER_MS);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [canPin, setCanPin] = useState(false);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [canRequest, setCanRequest] = useState(false);
  const [driverRequests, setDriverRequests] = useState<DriverRequest[]>([]);
  const [viewers, setViewers] = useState<Extract<Down, { t: "presence" }>["viewers"]>([]);
  const [clipboardText, setClipboardText] = useState<string | null>(null);
  const [clipboardError, setClipboardError] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<DownloadEntry[]>([]);
  const [chromeByTab, setChromeByTab] = useState<
    Record<TabId, Extract<Down, { t: "chrome" }> | undefined>
  >({});

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    let socket: GatewaySocket | null = null;
    const sound = createSoundOutput(
      (enabled) => mirrorRef.current?.setSound(enabled),
      setSoundState,
    );
    soundRef.current = sound;
    const mic = createViewerMicrophone((message) => socket?.send(message), setMicStatus);
    micRef.current = mic;
    let viewerId: string | null = null;
    let driver = false;
    let reserved = false;
    let controlId = "";
    let sessionId: string | null = null;
    let currentTab: TabId | null = null;
    let pxView: PxView | null = null;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const reportViewport = () => {
      resizeTimer = null;
      if (!driver || reserved || currentTab === null) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w <= 0 || h <= 0) return;
      socket?.send({ t: "view", tab: currentTab, w, h, dpr: window.devicePixelRatio || 1 });
    };
    const reportViewportNow = () => {
      if (resizeTimer !== null) clearTimeout(resizeTimer);
      resizeTimer = null;
      reportViewport();
    };
    const scheduleViewport = (delay = 300) => {
      if (resizeTimer !== null) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(reportViewport, delay);
    };
    const echo = createEchoFilter();
    const uploads = createFileUploadRelay({
      onError: (error) => console.error("file upload failed", error),
    });
    const scroll = createScrollFilter({ send: (message) => socket?.send(message) });
    const pipeline = new EventPipeline()
      .use(echo)
      .use(scroll)
      .onReset(echo.reset)
      .onReset(scroll.reset);
    const restoreHooks = createRebuildRestoreHooks().use(echo.restoreHook);
    const clock = createServerClock({ bufferMs: DEFAULT_LIVE_BUFFER_MS });
    const resync = createResyncController({
      windowMs: configuredResyncWindowMs(),
      send: (message) => socket?.send(message),
      autoPx: (tab) => socket?.send({ t: "mode", tab, mode: "px" }),
      onStateChange(state) {
        setResyncByTab((current) => ({ ...current, [state.tab]: state }));
      },
    });
    const mirror = createMirror({
      container: host,
      pipeline,
      clock,
      restoreHooks,
      hybrid: { send: (message) => socket?.send(message), onCount: setSurfaceCount },
      rtc: {
        onSound: sound.receive,
        send(tab, lane, payload) {
          socket?.send({ t: "rtc-sig", tab, lane, payload });
        },
        onError(error) {
          console.warn("mirror media WebRTC unavailable", error);
        },
      },
      onSnapshotApplied(snapshot) {
        resync.recovered(snapshot.tab);
        // A follower may receive the driver's viewport snapshot while its replay is scaled.
        // Never pre-ack that geometry: queued follower input must stay gated across a transfer.
        if (driver && snapshot.reason === "viewport") {
          socket?.send({ t: "view-ack", tab: snapshot.tab, epoch: snapshot.epoch });
        }
      },
      requestResync(tab, reason) {
        resync.request(tab, reason);
      },
      attachInteraction(tab, replayer) {
        return attachMirrorInput({
          replayer,
          tab,
          send: textDelivery.send,
          onCompositionStart: textDelivery.dismiss,
          onEditableFocus: echo.setFocused,
          onEditableInput: echo.input,
          onKeyDown: echo.keyDown,
          onFileSelection: (tab, input) => {
            if (driver) uploads.select(tab, input);
            else input.value = "";
          },
          scrollFilter: scroll,
        });
      },
    });
    mirrorRef.current = mirror;
    const ensurePxView = (): PxView => {
      if (pxView !== null) return pxView;
      pxView = createPxView({
        container: host,
        send: textDelivery.send,
        onEnterPx: () => mirror.teardown(),
        onViewportApplied(tab, epoch) {
          if (driver) socket?.send({ t: "view-ack", tab, epoch });
        },
      });
      if (currentTab !== null) pxView.selectTab(currentTab);
      pxViewRef.current = pxView;
      return pxView;
    };
    const resizeObserver = new ResizeObserver(() => {
      mirror.refreshViewportLayout();
      scheduleViewport();
    });
    resizeObserver.observe(host);
    const onWindowResize = () => scheduleViewport();
    window.addEventListener("resize", onWindowResize);
    const cleanup = () => {
      sound.stop();
      soundRef.current = null;
      mic.dispose();
      micRef.current = null;
      textDelivery.dispose();
      socket?.close();
      resizeObserver.disconnect();
      window.removeEventListener("resize", onWindowResize);
      if (resizeTimer !== null) clearTimeout(resizeTimer);
      socketRef.current = null;
      mirrorRef.current = null;
      pxViewRef.current = null;
      pxView?.destroy();
      pxView = null;
      resync.dispose();
      uploads.dispose();
      mirror.teardown();
    };

    const fixture = new URLSearchParams(window.location.search).get("fixture");
    if (fixture !== null) {
      setActiveTab("fixture-tab");
      setConnection("open");
      void replayFixture(fixture, mirror).catch((error: unknown) => {
        host.dataset.mirrorState = "error";
        host.textContent = error instanceof Error ? error.message : String(error);
      });
      return cleanup;
    }

    socket = connectGateway(
      gatewayUrl,
      (message: Down) => {
        if (message.t === "input-ack") return textDelivery.acknowledge(message);
        mic.handle(message);
        if (message.t === "mic-state") return;
        // A reconnect to a pixel tab starts with its mode and last frame, without a DOM snapshot.
        if (message.t === "mode" && message.mode === "px" && currentTab !== message.tab) {
          currentTab = message.tab;
          setActiveTab(message.tab);
          ensurePxView().selectTab(message.tab);
          scheduleViewport(0);
        }
        if (message.t === "px" || (message.t === "mode" && message.mode === "px")) {
          ensurePxView().handle(message);
        } else if (message.t === "mode") {
          pxView?.handle(message);
        }
        mirror.handle(message.t === "driver" && reserved ? { ...message, viewerId: "" } : message);
        if (message.t === "hello") {
          setGpu(message.gpu);
          setCanPin(message.canPin === true);
          viewerId = message.viewerId;
          sessionId = message.sessionId;
          setViewerId(message.viewerId);
          driver = message.role === "driver";
          controlId = driver ? message.viewerId : "";
          setDriverId(controlId || null);
          scheduleViewport(0);
        }
        if (message.t === "driver") {
          if (controlId !== (message.viewerId ?? "")) setDriverRequests([]);
          controlId = message.viewerId ?? "";
          setDriverId(message.viewerId);
          setCanRequest(message.canRequest === true);
          const wasDriver = driver;
          driver = viewerId !== null && message.viewerId === viewerId;
          if (!driver) {
            sound.stop();
            mic.stop();
            uploads.clear();
          }
          // Presence rebroadcasts the current driver on every join. Only a real role transition
          // needs a fresh measurement; resending an unchanged view rebuilds the remote epoch.
          if (driver && !wasDriver) scheduleViewport(0);
        }
        if (message.t === "driver-request") {
          setDriverRequests((previous) => {
            const next = previous.filter((entry) => entry.viewerId !== message.viewerId);
            if (message.state === "pending" || message.viewerId === viewerId) next.push(message);
            return next;
          });
        }
        if (message.t === "presence") setViewers(message.viewers);
        if (message.t === "clip") {
          setClipboardText(message.text);
          setClipboardError(null);
        }
        if (message.t === "snapshot") {
          const tabChanged = currentTab !== message.tab;
          currentTab = message.tab;
          setActiveTab(message.tab);
          if (tabChanged) scheduleViewport(0);
        }
        if (message.t === "chrome") {
          setChromeByTab((current) => ({ ...current, [message.tab]: message }));
          setActiveTab((current) => current ?? message.tab);
        }
        if (message.t === "mode") {
          setModeByTab((current) => ({ ...current, [message.tab]: message.mode }));
        }
        if (message.t === "tabs") {
          setTabs(message.tabs);
          setHybridTabs((previous) => {
            if (!previous.size) return previous;
            const next = new Set(
              message.tabs.filter((tab) => previous.has(tab.id)).map((tab) => tab.id),
            );
            return next.size === previous.size ? previous : next;
          });
          const active = message.tabs.find((tab) => tab.active);
          if (active !== undefined) {
            devicePin(active.pinned ? active.id : null);
            if (reserved !== !!active.reserved) {
              reserved = !!active.reserved;
              mirror.handle({ t: "driver", viewerId: reserved ? "" : controlId });
              if (reserved) {
                sound.stop();
                mic.stop();
                uploads.clear();
              } else if (driver) scheduleViewport(0);
            }
            const tabChanged = currentTab !== active.id;
            currentTab = active.id;
            setActiveTab(active.id);
            pxView?.selectTab(active.id);
            if (mirror.getActiveTab() !== null && mirror.getActiveTab() !== active.id) {
              mirror.selectTab(active.id);
            }
            if (tabChanged) scheduleViewport(0);
          }
        }
        if (message.t === "download" && !dismissedDownloadIdsRef.current.has(message.id)) {
          setDownloads((current) => updateDownloads(current, message));
        }
        if (message.t === "filepick" && driver && sessionId !== null) {
          uploads.handlePick(message, sessionId);
        }
      },
      {
        onRttSample(sample) {
          clock.observeRtt(sample);
          setRttMs(sample);
          setBufferMs(clock.liveBufferMs());
        },
        onStateChange(state, reconnected) {
          setConnection(state);
          if (state === "closed") {
            setCanRequest(false);
            setDriverRequests([]);
            sound.stop();
            textDelivery.disconnect();
            mic.stop();
            setGpu(undefined);
            mirror.connectionLost();
          }
          if (state === "open" && reconnected) {
            // D7: the new viewer identity has no acknowledged viewport. Put `view` on the wire
            // before recovery or queued input; the gateway epoch gate drops input until the
            // resulting viewport snapshot is acknowledged.
            reportViewportNow();
            mirror.connectionRestored();
          }
        },
        onProtocolError(error) {
          const tab = mirror.getActiveTab();
          if (tab !== null) resync.request(tab, error.message);
        },
      },
    );
    socketRef.current = socket;

    return cleanup;
  }, []);

  const selected = tabs.find((tab) => tab.id === activeTab);
  const tabUrl = selected?.url;
  const canManage = connection === "open" && viewerId !== null && driverId === viewerId;
  const canDrive = canManage && !selected?.reserved;
  const pixel = activeTab !== null && modeByTab[activeTab] === "px";
  const hybrid = !pixel && canDrive && activeTab !== null && hybridTabs.has(activeTab);
  const unreachable = activeTab !== null && chromeByTab[activeTab]?.unreachable;
  useLayoutEffect(() => {
    mirrorRef.current?.setHybrid(hybrid && !unreachable ? activeTab : null);
  }, [hybrid, activeTab, unreachable]);
  const origin =
    activeTab === null || unreachable
      ? null
      : micOrigin(chromeByTab[activeTab]?.url ?? tabUrl ?? "");
  const documentId = activeTab === null ? undefined : chromeByTab[activeTab]?.documentId;
  const editorKey = JSON.stringify([
    activeTab,
    documentId,
    origin,
    viewerId,
    driverId,
    !!unreachable,
  ]);
  useLayoutEffect(() => {
    textDelivery.bind(activeTab, documentId);
  }, [editorKey, textDelivery]);
  useLayoutEffect(() => {
    soundRef.current?.stop();
  }, [activeTab, origin]);
  const sharing = micStatus.stage !== "off";
  const canShare = canDrive && origin !== null;
  return (
    <div id="shell">
      <TabStrip
        tabs={tabs}
        canManage={canManage}
        canPin={canPin && connection === "open"}
        chromeByTab={chromeByTab}
        onActivate={(tab) => {
          pxViewRef.current?.selectTab(tab);
          if (modeByTab[tab] !== "px") mirrorRef.current?.selectTab(tab);
          setActiveTab(tab);
        }}
        send={(message) => socketRef.current?.send(message)}
      />
      <UrlBar
        tab={canDrive ? activeTab : null}
        chrome={activeTab === null ? null : (chromeByTab[activeTab] ?? null)}
        send={(message) => socketRef.current?.send(message)}
      />
      <header id="connection-state" data-state={connection}>
        <span>{connection}</span>
        <Presence
          viewers={viewers}
          viewerId={viewerId}
          driverId={driverId}
          canRequest={canRequest}
          requests={driverRequests}
          send={(message) => socketRef.current?.send(message)}
        />
        <div class="session-tools">
          <TextEntry
            key={editorKey}
            disabled={!activeTab || !canDrive || !!unreachable}
            dismiss={textDelivery.dismiss}
            delivery={delivery?.tab === activeTab ? delivery : null}
            send={(insert) =>
              activeTab ? textDelivery.send({ t: "text", tab: activeTab, insert }) : undefined
            }
          />
          <button
            id="sound"
            type="button"
            disabled={!activeTab || !canDrive}
            aria-pressed={soundState === "on"}
            title={
              soundState === "on" ? "Mute remote media" : "Play remote media and incoming calls"
            }
            onClick={() => soundRef.current?.toggle()}
          >
            {soundState === "on" ? "Mute" : soundState === "error" ? "Retry sound" : "Sound"}
          </button>
          <button
            id="mic"
            type="button"
            disabled={!sharing && !canShare}
            aria-pressed={sharing}
            title={
              sharing
                ? "Stop sharing your microphone"
                : canShare
                  ? "Share microphone with " + origin
                  : "Driver only. Open a secure site first."
            }
            onClick={() => {
              if (sharing) micRef.current?.stop();
              else if (canShare && activeTab) void micRef.current?.toggle(activeTab, origin);
            }}
          >
            {sharing ? (micStatus.stage === "pending" ? "Cancel mic" : "● Stop mic") : "Share mic"}
          </button>
          {(["DOM", "Hybrid", "Pixel"] as const).map((view) => (
            <button
              key={view}
              type="button"
              class="view-mode"
              aria-label={`Use ${view === "DOM" ? view : view.toLowerCase()} view`}
              aria-pressed={
                view === "Pixel" ? pixel : view === "Hybrid" ? hybrid : !pixel && !hybrid
              }
              disabled={!activeTab || !canDrive}
              title={
                view === "Hybrid"
                  ? `Fill missing media from the host. ${surfaceCount} active regions`
                  : undefined
              }
              data-surfaces={view === "Hybrid" && hybrid ? surfaceCount : undefined}
              onClick={() => {
                if (!activeTab) return;
                setHybridTabs((prev) => {
                  const next = new Set(prev);
                  if (view === "Hybrid") next.add(activeTab);
                  else next.delete(activeTab);
                  return next;
                });
                if (pixel !== (view === "Pixel")) {
                  socketRef.current?.send({
                    t: "mode",
                    tab: activeTab,
                    mode: pixel ? "dom" : "px",
                  });
                }
              }}
            >
              {view}
            </button>
          ))}
        </div>
      </header>
      {micStatus.error && (
        <div id="mic-error" role="alert">
          {micStatus.error}{" "}
          <button type="button" onClick={() => setMicStatus({ stage: "off" })}>
            Dismiss
          </button>
        </div>
      )}
      <main
        id="mirror-host"
        ref={hostRef}
        inert={selected?.reserved || undefined}
        aria-hidden={unreachable || undefined}
      />
      {unreachable && (
        <div id="navigation-error" role="alert">
          <strong>The host could not open this page.</strong>
          <span>Check the address or the host’s network connection.</span>
          <button
            type="button"
            onClick={() => {
              if (activeTab === null) return;
              const url = chromeByTab[activeTab]?.url;
              if (url) socketRef.current?.send({ t: "nav", tab: activeTab, action: "go", url });
            }}
          >
            Try again
          </button>
        </div>
      )}
      <HudLayer
        gpu={gpu}
        hybridRegions={hybrid ? surfaceCount : undefined}
        connection={connection}
        rttMs={rttMs}
        bufferMs={bufferMs}
        activeTab={activeTab}
        tabs={tabs}
        modeByTab={modeByTab}
        resyncByTab={resyncByTab}
        viewerId={viewerId}
        driverId={driverId}
      />
      <DownloadTray
        downloads={downloads}
        onDismiss={(id) => {
          dismissedDownloadIdsRef.current.add(id);
          setDownloads((current) => dismissDownload(current, id));
        }}
      />
      <ClipboardPrompt
        text={clipboardText}
        error={clipboardError}
        onCopied={() => {
          setClipboardText(null);
          setClipboardError(null);
        }}
        onCopyError={(error) => {
          setClipboardError(error instanceof Error ? error.message : "Clipboard write failed");
        }}
      />
    </div>
  );
}
