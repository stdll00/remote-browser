/** Compact presence and driver controls outside the replay iframe. */
import type { Down, PresenceEntry, Up } from "@mirror/protocol";

export type DriverRequest = Extract<Down, { t: "driver-request" }>;

export interface PresenceProps {
  viewers: readonly PresenceEntry[];
  viewerId: string | null;
  driverId: string | null;
  canRequest: boolean;
  requests: readonly DriverRequest[];
  send: (message: Up) => void;
}

export function Presence({
  viewers,
  viewerId,
  driverId,
  canRequest,
  requests,
  send,
}: PresenceProps) {
  const isDriver = viewerId !== null && viewerId === driverId;
  const own = requests.find((request) => request.viewerId === viewerId);
  const incoming = isDriver ? requests.find((request) => request.state === "pending") : undefined;
  const requester = viewers.find((viewer) => viewer.id === incoming?.viewerId);
  const respond = (accept: boolean) => {
    if (incoming)
      send({ t: "driver-response", to: incoming.viewerId, requestId: incoming.requestId, accept });
  };
  return (
    <section
      id="presence-chrome"
      aria-label="Connected viewers"
      data-viewer-role={viewerId === null ? "pending" : isDriver ? "driver" : "follower"}
    >
      <ul>
        {viewers.map((viewer) => (
          <li
            key={viewer.id}
            data-viewer-id={viewer.id}
            data-driver={viewer.id === driverId ? "true" : "false"}
            title={viewer.id}
          >
            <span class="presence-name">
              {viewer.name}
              {viewer.id === viewerId ? " (you)" : ""}
            </span>
            {viewer.id === driverId && <span class="presence-driver">Driver</span>}
          </li>
        ))}
      </ul>
      {viewerId !== null && driverId === null && <span class="driver-status">No driver</span>}
      {viewerId !== null && !isDriver && driverId !== null && canRequest && (
        <>
          <span class="driver-status" role="status">
            {own?.state === "declined" && "Declined"}
            {own?.state === "expired" && "Expired"}
            {own?.state === "pending" && "Waiting for approval…"}
          </span>
          {own?.state !== "pending" && (
            <button
              type="button"
              class="request-driver"
              title="Ask the current driver to give you control of the shared browser"
              onClick={() => send({ t: "driver-request" })}
            >
              Request control
            </button>
          )}
        </>
      )}
      {incoming && requester && (
        <div
          class="driver-prompt"
          key={incoming.requestId}
          role="group"
          aria-label="Control request"
        >
          <p role="alert">
            <strong>{requester.name}</strong> wants to control the shared browser. Giving control
            switches you to view only.
          </p>
          <div>
            <button type="button" onClick={() => respond(false)}>
              Decline
            </button>
            <button type="button" onClick={() => respond(true)}>
              Give control
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
