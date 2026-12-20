/**
 * rrweb 2.1.1's numeric canvas sampler creates a Worker from a string blob URL during record().
 * Documents that enforce Trusted Types for script URLs reject that constructor synchronously,
 * aborting the entire recorder before its first FullSnapshot. Probe the same capability before
 * enabling that optional sampler; the separate canvas WebRTC plugin does not depend on it.
 */
export function canStartCanvasSnapshotWorker(scope: typeof globalThis = globalThis): boolean {
  if (
    typeof scope.Worker !== "function" ||
    typeof scope.Blob !== "function" ||
    typeof scope.URL?.createObjectURL !== "function"
  ) {
    return false;
  }

  try {
    // Chromium can terminate the renderer during blob registration in a
    // cross-origin child. Check the top window before creating even the
    // probe URL. A nested frame may have a same-origin immediate parent.
    if (scope.top?.origin !== scope.origin) return false;
    const url = scope.URL.createObjectURL(
      new scope.Blob([""], { type: "text/javascript;charset=utf-8" }),
    );
    try {
      const worker = new scope.Worker(url);
      worker.terminate();
      return true;
    } finally {
      scope.URL.revokeObjectURL(url);
    }
  } catch {
    return false;
  }
}
