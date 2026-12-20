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
  let editor: { tab: TabId | null; documentId?: number } | undefined;
  const clear = () => {
    if (!latest) return;
    clearTimeout(timer);
    latest = null;
    notify(null);
  };
  const finish = (confirmed: boolean) => {
    if (latest?.state !== "sending") return;
    clearTimeout(timer);
    latest = { ...latest, state: confirmed ? "confirmed" : "unconfirmed" };
    notify(latest);
    timer = setTimeout(clear, confirmed ? 2200 : 8000);
  };
  return {
    // Never reuse a receipt or a pending timer across tabs, documents or driver changes.
    bind(tab: TabId | null, documentId?: number) {
      clear();
      editor = { tab, documentId };
    },
    send(msg: Up) {
      if (msg.t === "text" || msg.t === "value") {
        if (editor && editor.tab !== msg.tab) return;
        if (editor?.documentId !== undefined) msg = { ...msg, documentId: editor.documentId };
      }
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
      if (latest?.state !== "sending") clear();
    },
    disconnect() {
      if (latest?.state === "confirmed") clear();
      else finish(false);
    },
    dispose() {
      clearTimeout(timer);
      latest = null;
    },
  };
}
