import { describe, expect, it, vi } from "vitest";
import { canStartCanvasSnapshotWorker } from "./canvas-snapshot";

function recorderScope(top: object) {
  const createObjectURL = vi.fn(() => "blob:https://app.example/worker");
  const revokeObjectURL = vi.fn();
  const terminate = vi.fn();
  const scope = {
    origin: "https://app.example",
    top,
    Blob,
    URL: { createObjectURL, revokeObjectURL },
    Worker: class {
      terminate = terminate;
    },
  } as unknown as typeof globalThis;
  return { scope, createObjectURL, revokeObjectURL, terminate };
}

describe("canvas snapshot worker preflight", () => {
  it("avoids registering even a probe blob in cross-origin descendants", () => {
    const { scope, createObjectURL } = recorderScope({
      get origin() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
    expect(canStartCanvasSnapshotWorker(scope)).toBe(false);
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("allows same-origin frames and releases the temporary worker and URL", () => {
    const { scope, revokeObjectURL, terminate } = recorderScope({ origin: "https://app.example" });
    expect(canStartCanvasSnapshotWorker(scope)).toBe(true);
    expect(terminate).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:https://app.example/worker");
  });

  it("keeps DOM recording available if blob creation is denied", () => {
    const { scope, createObjectURL } = recorderScope({ origin: "https://app.example" });
    createObjectURL.mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    expect(canStartCanvasSnapshotWorker(scope)).toBe(false);
  });
});
