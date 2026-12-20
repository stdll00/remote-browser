import type { HostGpu } from "@mirror/protocol";
import type { Browser, BrowserContext } from "puppeteer-core";

export interface ProbeResult {
  status: "passed" | "unavailable" | "failed";
  vendor?: string;
  architecture?: string;
  description?: string;
  fallback?: boolean;
  fp16?: boolean;
}

// Keep browser-specific device strings and driver details out of the viewer protocol.
export function classifyGpu(result: ProbeResult): HostGpu {
  if (result.status !== "passed") return { status: result.status };
  const vendor = result.vendor?.toLowerCase() ?? "";
  const identity = [vendor, result.architecture, result.description].join(" ");
  if (
    result.fallback ||
    /swiftshader|llvmpipe|lavapipe|software|basic render|\bwarp\b|\bcpu\b/i.test(identity)
  ) {
    return { status: "software", fp16: result.fp16 };
  }
  // An empty or redacted identity cannot establish that compute ran on physical hardware.
  const known = ["nvidia", "amd", "intel", "apple", "qualcomm", "arm"].includes(vendor);
  if (!known || result.fallback !== false) return { status: "unverified", fp16: result.fp16 };
  return { status: "hardware", vendor, fp16: result.fp16 };
}

// Fixed code, evaluated only in the temporary page below. Use an expression string to
// keep the gateway's Node-only TS environment independent of the browser WebGPU types.
const CHECK = `(async () => {
  if (!isSecureContext || !navigator.gpu) return { status: "unavailable" };
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) return { status: "unavailable" };
  const info = adapter.info ?? {};
  const metadata = {
    vendor: info.vendor, architecture: info.architecture, description: info.description,
    fallback: info.isFallbackAdapter ?? adapter.isFallbackAdapter,
    fp16: adapter.features.has("shader-f16")
  };
  const device = await adapter.requestDevice();
  try {
    const input = device.createBuffer({ size: 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const output = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readback = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(input, 0, new Float32Array([1,2,3,4, 5,6,7,8]));
    device.pushErrorScope("validation");
    const module = device.createShaderModule({code: \`
      @group(0) @binding(0) var<storage, read> matrices: array<f32>;
      @group(0) @binding(1) var<storage, read_write> product: array<f32>;
      @compute @workgroup_size(2, 2)
      fn multiply(@builtin(global_invocation_id) id: vec3u) {
        let row = 2u * id.y;
        let col = 4u + id.x;
        product[row + id.x] = matrices[row] * matrices[col] + matrices[row+1u] * matrices[col+2u];
      }
    \`});
    const pipeline = await device.createComputePipelineAsync({layout: "auto", compute: {module, entryPoint:"multiply"}});
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [input,output].map((buffer,binding) => ({binding, resource:{buffer}}))
    });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,group);
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(output,0,readback,0,16);
    device.queue.submit([encoder.finish()]);
    if (await device.popErrorScope()) return {status:"failed"};
    await readback.mapAsync(GPUMapMode.READ);
    const values = new Float32Array(readback.getMappedRange());
    const correct = [19,22,43,50].every((value,i) => values[i] === value);
    readback.unmap();
    return { ...metadata, status: correct ? "passed" : "failed" };
  } finally {
    device.destroy();
  }
})()`;

export async function checkHostGpu(browser: Browser, timeoutMs = 12000): Promise<HostGpu> {
  // Run once, before target discovery, in the same browser as the eventual session.
  // Fulfill the secure origin locally. Never execute in a user's browsing context.
  let context: BrowserContext | undefined;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async (): Promise<HostGpu> => {
    const isolated = await browser.createBrowserContext();
    if (expired) {
      await isolated.close();
      return { status: "failed" };
    }
    context = isolated;
    const page = await context.newPage();
    const url = "https://gpu-check.invalid/";
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const action =
        request.url() === url
          ? request.respond({
              contentType: "text/html",
              body: "<!doctype html><title>Checking WebGPU</title>",
            })
          : request.abort();
      void action.catch(() => {});
    });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    return classifyGpu((await page.evaluate(CHECK)) as ProbeResult);
  };
  try {
    const timeout = new Promise<HostGpu>((resolve) => {
      timer = setTimeout(() => {
        expired = true;
        resolve({ status: "failed" });
      }, timeoutMs);
    });
    return await Promise.race([run(), timeout]);
  } catch {
    return { status: "failed" };
  } finally {
    clearTimeout(timer);
    await context?.close();
  }
}
