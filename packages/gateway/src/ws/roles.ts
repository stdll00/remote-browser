/**
 * Driver/viewer roles, one driver per tab, driver transfer, and presence broadcasts.
 *
 * Roles are deliberately limited to driver and viewer. A viewer-role connection's
 * input msgs are dropped server-side; `driver-transfer` moves input rights and re-runs viewport
 * negotiation (D7).
 */
import { encodeMsg, type Down, type Up } from "@mirror/protocol";
import { randomUUID } from "node:crypto";
import type { SessionRole } from "../auth/invite";

type ViewMsg = Extract<Up, { t: "view" }>;
type DriverRequest = Extract<Down, { t: "driver-request" }>;
const REQUEST_TIMEOUT_MS = 30_000;

export type RoleSender = (msg: Down, serialized: string) => void;

export interface RoleConnectionOptions {
  sessionId: string;
  inviteRole: SessionRole;
  send: RoleSender;
  viewerId?: string;
  name?: string;
}

export interface DriverChange {
  sessionId: string;
  from: string;
  to: string;
  viewport: ViewMsg | undefined;
  reason: "transfer" | "disconnect";
}

export interface RoleManagerOptions {
  createViewerId?: () => string;
  now?: () => number;
  onPinChange?: (viewerId: string, tab: string, enabled: boolean) => void;
  /** Integration feeds the saved `view` back into ViewportAgreement to lock and rerun D7. */
  onDriverChange?: (change: DriverChange) => void;
}

export type UpDisposition = "forwarded" | "handled" | "dropped";

export interface RoleManager {
  connect(options: RoleConnectionOptions): string;
  disconnect(viewerId: string): void;
  isDriver(viewerId: string): boolean;
  pinFor(viewerId: string): string | undefined;
  isPinned(tab: string): boolean;
  setPin(viewerId: string, tab?: string): boolean;
  releaseTab(tab: string): void;
  role(viewerId: string): SessionRole | undefined;
  /**
   * The sole upstream entry point. Driver-only messages are rejected before `forward` runs;
   * transfer messages are consumed here and never leak into another handler.
   */
  routeUp(
    viewerId: string,
    msg: Up,
    forward: (msg: Up) => void | Promise<void>,
  ): Promise<UpDisposition>;
}

interface Peer {
  viewerId: string;
  sessionId: string;
  inviteRole: SessionRole;
  name: string;
  send: RoleSender;
  latestViewport?: ViewMsg;
  pin?: string;
  request?: { id: string; driver: Peer; timer: NodeJS.Timeout };
}

interface RoleSession {
  peers: Map<string, Peer>;
  driverId?: string;
}

const DRIVER_ONLY_TAGS: ReadonlySet<Up["t"]> = new Set([
  "mic",
  "view",
  "view-ack",
  "ptr",
  "key",
  "text",
  "value",
  "ime",
  "scroll",
  "nav",
  "mode",
  "surface",
  "clip",
]);

export function createRoleManager(options: RoleManagerOptions = {}): RoleManager {
  const createViewerId = options.createViewerId ?? randomUUID;
  const now = options.now ?? Date.now;
  const peers = new Map<string, Peer>();
  const sessions = new Map<string, RoleSession>();
  // Target IDs belong to one Chromium process. A pinned driver may operate only
  // its own target. The ordinary driver keeps the tab strip and all other tabs.
  const owners = new Map<string, Peer>();

  function finishRequest(peer: Peer, state?: Exclude<DriverRequest["state"], "pending">) {
    const request = peer.request;
    if (!request) return;
    clearTimeout(request.timer);
    delete peer.request;
    // A successful handoff is announced by the authoritative driver change.
    if (!state) return;
    const message: DriverRequest = {
      t: "driver-request",
      viewerId: peer.viewerId,
      requestId: request.id,
      state,
    };
    if (peers.has(peer.viewerId)) send(peer, message);
    if (peers.has(request.driver.viewerId)) send(request.driver, message);
  }

  function setPin(viewerId: string, tab?: string): boolean {
    const peer = peers.get(viewerId);
    if (!peer || peer.inviteRole !== "driver" || peer.pin === tab) return false;
    const session = sessions.get(peer.sessionId)!;
    if (tab !== undefined) {
      if (!tab || peer.pin || owners.has(tab)) return false;
      owners.set(tab, peer);
      peer.pin = tab;
      if (session.driverId === viewerId) {
        session.driverId = [...session.peers.values()].find(
          (candidate) => candidate.inviteRole === "driver" && !candidate.pin,
        )?.viewerId;
      }
    } else {
      const previous = peer.pin;
      if (!previous) return false;
      owners.delete(previous);
      delete peer.pin;
      session.driverId ??= viewerId;
      options.onPinChange?.(viewerId, previous, false);
    }
    delete peer.latestViewport;
    if (tab) options.onPinChange?.(viewerId, tab, true);
    broadcastDriver(session);
    return true;
  }
  function isDriver(viewerId: string) {
    const peer = peers.get(viewerId);
    return (
      peer !== undefined && (!!peer.pin || sessions.get(peer.sessionId)?.driverId === viewerId)
    );
  }

  return {
    pinFor: (viewerId) => peers.get(viewerId)?.pin,
    isPinned: (tab) => owners.has(tab),
    setPin,
    releaseTab(tab) {
      const owner = owners.get(tab);
      if (owner) setPin(owner.viewerId);
    },
    connect(connection) {
      if (connection.sessionId.length === 0) throw new TypeError("sessionId must not be empty");
      if (connection.inviteRole !== "driver" && connection.inviteRole !== "viewer") {
        throw new TypeError("inviteRole must be driver or viewer");
      }
      const viewerId = connection.viewerId ?? createViewerId();
      if (viewerId.length === 0 || peers.has(viewerId)) {
        throw new Error("viewerId must be non-empty and unique");
      }
      const peer: Peer = {
        viewerId,
        sessionId: connection.sessionId,
        inviteRole: connection.inviteRole,
        name: connection.name?.trim() || viewerId,
        send: connection.send,
      };
      const session = sessions.get(peer.sessionId) ?? { peers: new Map<string, Peer>() };
      session.peers.set(viewerId, peer);
      sessions.set(peer.sessionId, session);
      peers.set(viewerId, peer);
      if (session.driverId === undefined && peer.inviteRole === "driver") {
        session.driverId = viewerId;
      }

      send(peer, {
        t: "hello",
        viewerId,
        role: session.driverId === viewerId ? "driver" : "viewer",
        sessionId: peer.sessionId,
        serverTs: now(),
      });
      broadcastState(session);
      return viewerId;
    },
    disconnect(viewerId) {
      const peer = peers.get(viewerId);
      if (peer === undefined) return;
      const session = sessions.get(peer.sessionId);
      peers.delete(viewerId);
      finishRequest(peer, "cancelled");
      if (peer.pin) {
        owners.delete(peer.pin);
        options.onPinChange?.(viewerId, peer.pin, false);
      }
      if (session === undefined) return;
      session.peers.delete(viewerId);

      if (session.driverId === viewerId) {
        const replacement = [...session.peers.values()].find(
          (candidate) => candidate.inviteRole === "driver" && !candidate.pin,
        );
        session.driverId = replacement?.viewerId;
        if (replacement !== undefined) {
          options.onDriverChange?.({
            sessionId: peer.sessionId,
            from: viewerId,
            to: replacement.viewerId,
            viewport: replacement.latestViewport,
            reason: "disconnect",
          });
        }
      }

      if (session.peers.size === 0) {
        sessions.delete(peer.sessionId);
      } else {
        broadcastState(session);
      }
    },
    isDriver,
    role(viewerId) {
      const peer = peers.get(viewerId);
      if (peer === undefined) return undefined;
      return isDriver(viewerId) ? "driver" : "viewer";
    },
    async routeUp(viewerId, msg, forward) {
      const peer = peers.get(viewerId);
      if (peer === undefined) return "dropped";
      const session = sessions.get(peer.sessionId);
      if (session === undefined) return "dropped";

      if (msg.t === "nav" && (msg.action === "pin" || msg.action === "unpin")) {
        // Only a full-access device can leave the shared driver group.
        if (peer.inviteRole !== "driver") return "dropped";
        await forward(msg);
        return "forwarded";
      }
      if (peer.pin && msg.t === "nav" && ["newtab", "activate", "close"].includes(msg.action))
        return "dropped";
      if ("tab" in msg && msg.t !== "rtc-sig" && msg.t !== "resync-req") {
        if (peer.pin && peer.pin !== msg.tab) return "dropped";
        const owner = owners.get(msg.tab);
        if (
          owner &&
          owner !== peer &&
          !(msg.t === "nav" && (msg.action === "newtab" || msg.action === "activate"))
        )
          return "dropped";
      }
      if (msg.t === "view") peer.latestViewport = { ...msg };
      if (msg.t === "driver-request") {
        if (peer.pin || !session.driverId || session.driverId === viewerId) return "dropped";
        const driver = session.peers.get(session.driverId);
        if (!driver || driver.pin) return "dropped";
        if (peer.request) return "handled";
        const requestId = randomUUID();
        const timer = setTimeout(() => finishRequest(peer, "expired"), REQUEST_TIMEOUT_MS);
        timer.unref();
        peer.request = { id: requestId, driver, timer };
        const request: DriverRequest = {
          t: "driver-request",
          viewerId,
          requestId,
          state: "pending",
        };
        send(peer, request);
        send(driver, request);
        return "handled";
      }
      if (msg.t === "driver-transfer" || msg.t === "driver-response") {
        if (session.driverId !== viewerId) return "dropped";
        const target = session.peers.get(msg.to);
        if (target === undefined || target.pin || target.viewerId === viewerId) return "dropped";
        if (msg.t === "driver-response") {
          if (
            target.request?.driver !== peer ||
            target.request.id !== msg.requestId ||
            typeof msg.accept !== "boolean"
          )
            return "dropped";
          if (!msg.accept) {
            finishRequest(target, "declined");
            return "handled";
          }
        }

        finishRequest(target);
        session.driverId = target.viewerId;
        options.onDriverChange?.({
          sessionId: peer.sessionId,
          from: viewerId,
          to: target.viewerId,
          viewport: target.latestViewport,
          reason: "transfer",
        });
        broadcastDriver(session);
        return "handled";
      }

      if (DRIVER_ONLY_TAGS.has(msg.t) && !isDriver(viewerId)) return "dropped";
      await forward(msg);
      return "forwarded";
    },
  };

  function broadcastState(session: RoleSession): void {
    const presence: Down = {
      t: "presence",
      viewers: [...session.peers.values()].map((peer) => ({ id: peer.viewerId, name: peer.name })),
    };
    broadcast(session, presence);
    broadcastDriver(session);
  }

  function broadcastDriver(session: RoleSession): void {
    for (const peer of session.peers.values()) {
      if (peer.request && (peer.pin || peer.request.driver.viewerId !== session.driverId)) {
        finishRequest(peer, "cancelled");
      }
      const id = peer.pin ? peer.viewerId : session.driverId;
      send(peer, {
        t: "driver",
        viewerId: id ?? null,
        ...(id && id !== peer.viewerId ? { canRequest: true } : {}),
      });
    }
  }

  function broadcast(session: RoleSession, msg: Down): void {
    const serialized = encodeMsg(msg);
    for (const peer of session.peers.values()) peer.send(msg, serialized);
  }

  function send(peer: Peer, msg: Down): void {
    peer.send(msg, encodeMsg(msg));
  }
}
