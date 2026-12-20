import type { Browser } from "puppeteer-core";
import { describe, expect, it, vi } from "vitest";
import { checkHostGpu, classifyGpu } from "./gpu";

describe("Host WebGPU", () => {
  it("requires both successful readback and a recognized non-fallback adapter", () => {
    const adapter = {
      vendor: "NVIDIA",
      fallback: false,
      architecture: "other",
      description: "driver details",
      fp16: true,
    };
    expect(classifyGpu({ ...adapter, status: "passed" })).toEqual({
      status: "hardware",
      vendor: "nvidia",
      fp16: true,
    });
    for (const status of ["failed", "unavailable"] as const) {
      expect(classifyGpu({ ...adapter, status })).toEqual({ status });
    }
    expect(classifyGpu({ status: "passed", vendor: "nvidia" }).status).toBe("unverified");
    expect(classifyGpu({ status: "passed", fallback: false }).status).toBe("unverified");
  });
  it("never reports a software adapter as hardware", () => {
    for (const adapter of [
      { architecture: "swiftshader" },
      { description: "Microsoft Basic Render Driver" },
      { fallback: true },
      { description: "llvmpipe (LLVM 16)" },
    ]) {
      expect(
        classifyGpu({ status: "passed", vendor: "nvidia", fallback: false, ...adapter }).status,
      ).toBe("software");
    }
  });
  it("closes the temporary context even if the GPU process stops responding", async () => {
    const close = vi.fn(async () => {});
    const browser = {
      createBrowserContext: async () => ({ newPage: () => new Promise(() => {}), close }),
    } as unknown as Browser;
    expect(await checkHostGpu(browser, 10)).toEqual({ status: "failed" });
    expect(close).toHaveBeenCalledOnce();
  });
});
