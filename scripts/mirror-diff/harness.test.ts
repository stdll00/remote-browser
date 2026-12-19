import assert from "node:assert/strict";
import test from "node:test";

import { isTransientInfraFailure } from "./harness";

test("classifies only known infrastructure failures as transient", () => {
  assert.equal(isTransientInfraFailure(new Error("Timed out waiting for gateway health")), true);
  assert.equal(isTransientInfraFailure(new Error("recorder not ready; retry snapshot")), true);
  assert.equal(
    isTransientInfraFailure(new Error("listen EADDRINUSE: address already in use")),
    true,
  );
  assert.equal(isTransientInfraFailure(new Error("static score 90.0% < 97.0%")), false);
  assert.equal(isTransientInfraFailure(new Error("observed 1 vx/vy rect fallbacks")), false);
  assert.equal(isTransientInfraFailure(new Error("server value did not match mirror")), false);
});

test("media and frame assertions must not trigger full-suite retries", () => {
  for (const message of [
    "Timed out waiting for Autoplay media initial connect mirrored media playback",
    "locator.waitFor: Timeout 60000ms exceeded",
    "cross-site resolve readiness prerequisite failed",
    "OOPIF readiness did not stabilize (Timed out waiting for authoritative OOPIF readiness focus)",
  ]) {
    assert.equal(isTransientInfraFailure(new Error(message)), false, message);
  }
});

test("fault probes are never transient even when they fail through a timeout", () => {
  const previous = process.env.P2_DIFF_FAULT;
  process.env.P2_DIFF_FAULT = "drop-child-frame";
  try {
    assert.equal(isTransientInfraFailure(new Error("Timed out waiting for gateway health")), false);
  } finally {
    if (previous === undefined) delete process.env.P2_DIFF_FAULT;
    else process.env.P2_DIFF_FAULT = previous;
  }
});
