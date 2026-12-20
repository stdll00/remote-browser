import type { Down, TabId, Up } from "@mirror/protocol";

export type Delivery = {
  tab: TabId;
  inputId: number;
  state: "sending" | "confirmed" | "unconfirmed";
};

// Only track the latest edit. A receipt contains no user text and is never a retry request.
export function createTextDelivery(
  send: (msg: Up) => void,
  notify: (value: Delivery | null) => void,
) {
  let id = 0;
  let latest: Delivery | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = (confirmed: boolean) => {
    if (latest?.state !== "sending") return;
    clearTimeout(timer);
    latest = { ...latest, state: confirmed ? "confirmed" : "unconfirmed" };
    notify(latest);
    timer = setTimeout(
      () => {
        latest = null;
        notify(null);
      },
      confirmed ? 2200 : 8000,
    );
  };
  return {
    send(msg: Up) {
      if (msg.t !== "text" && !(msg.t === "value" && msg.commit === false)) {
        send(msg);
        return;
      }
      clearTimeout(timer);
      latest = { inputId: ++id, tab: msg.tab, state: "sending" };
      notify(latest);
      timer = setTimeout(() => finish(false), 5000);
      send({ ...msg, inputId: id });
      return id;
    },
    acknowledge(msg: Extract<Down, { t: "input-ack" }>) {
      if (latest?.tab === msg.tab && latest.inputId === msg.inputId) finish(msg.applied === true);
    },
    dismiss() {
      if (!latest || latest.state === "sending") return;
      clearTimeout(timer);
      latest = null;
      notify(null);
    },
    disconnect() {
      finish(false);
    },
    dispose() {
      clearTimeout(timer);
      latest = null;
    },
  };
}
