import { expect, it, vi } from "vitest";
import { createTextDelivery } from "./delivery";

it("checks the latest tab and input id without retrying or exposing the draft", () => {
  vi.useFakeTimers();
  const send = vi.fn(),
    notify = vi.fn();
  const delivery = createTextDelivery(send, notify);
  const msg = { t: "text", tab: "T1", insert: "東京" } as const;
  const ack = { t: "input-ack", tab: "T1", inputId: 1, applied: true } as const;
  try {
    delivery.send(msg);
    expect(send).toHaveBeenCalledWith({ ...msg, inputId: 1 });
    delivery.send(msg);
    delivery.acknowledge(ack);
    delivery.acknowledge({ ...ack, tab: "T2", inputId: 2 });
    delivery.dismiss();
    expect(notify).toHaveBeenLastCalledWith({ tab: "T1", inputId: 2, state: "sending" });
    delivery.acknowledge({ ...ack, inputId: 2 });
    expect(notify).toHaveBeenLastCalledWith({ tab: "T1", inputId: 2, state: "confirmed" });
    delivery.dismiss();
    expect(notify).toHaveBeenLastCalledWith(null);
    delivery.send(msg);
    vi.advanceTimersByTime(5000);
    delivery.acknowledge({ ...ack, inputId: 3 });
    expect(notify).toHaveBeenLastCalledWith({ tab: "T1", inputId: 3, state: "unconfirmed" });
    delivery.send(msg);
    delivery.disconnect();
    expect(notify).toHaveBeenLastCalledWith({ tab: "T1", inputId: 4, state: "unconfirmed" });
    vi.advanceTimersByTime(8000);
    expect(notify).toHaveBeenLastCalledWith(null);
    expect(send).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(notify.mock.calls)).not.toContain("東京");
  } finally {
    delivery.dispose();
    vi.useRealTimers();
  }
});

it("discards previous tabs, late acknowledgements and confirmed status on disconnect", () => {
  const send = vi.fn();
  const notify = vi.fn();
  const delivery = createTextDelivery(send, notify);
  const msg = { t: "text", tab: "T1", insert: "東京" } as const;
  const ack = { t: "input-ack", tab: "T1", inputId: 1, applied: true } as const;
  try {
    delivery.bind("T1", 10);
    delivery.send(msg);
    expect(send).toHaveBeenLastCalledWith({ ...msg, inputId: 1, documentId: 10 });
    delivery.bind("T2", 11);
    delivery.send(msg);
    expect(send).toHaveBeenCalledTimes(1);
    delivery.bind("T1", 12);
    delivery.acknowledge(ack);
    expect(notify).toHaveBeenLastCalledWith(null);
    delivery.send(msg);
    delivery.acknowledge(ack);
    expect(notify).toHaveBeenLastCalledWith({ tab: "T1", inputId: 2, state: "sending" });
    delivery.acknowledge({ ...ack, inputId: 2 });
    expect(notify).toHaveBeenLastCalledWith({ tab: "T1", inputId: 2, state: "confirmed" });
    delivery.disconnect();
    expect(notify).toHaveBeenLastCalledWith(null);
  } finally {
    delivery.dispose();
  }
});
