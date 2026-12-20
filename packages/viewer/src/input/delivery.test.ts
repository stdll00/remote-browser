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
