import { expect, it } from "vitest";
import type { CdpSend } from "../types";
import { insertAndCheck } from "./text";

function editor() {
  const calls: string[] = [];
  const send: CdpSend = async (_session, method) => {
    calls.push(method);
    switch (method) {
      case "Page.getFrameTree":
        return { frameTree: { frame: { id: "main" } } };
      case "Page.createIsolatedWorld":
        return { executionContextId: 1 };
      case "Runtime.evaluate":
        return { result: { type: "function", objectId: "editor" } };
      case "Runtime.callFunctionOn":
        throw new Error("Editor navigated away");
      default:
        return {};
    }
  };
  return { send, calls };
}

it("drops the edit when control changes while resolving the editor", async () => {
  const { send, calls } = editor();
  expect(await insertAndCheck(send, "tab", "東京", () => false)).toBe(false);
  expect(calls).not.toContain("Input.insertText");
  expect(calls.at(-1)).toBe("Runtime.releaseObject");
});

it("releases the editor without repeating an insert when confirmation fails", async () => {
  const { send, calls } = editor();
  await expect(insertAndCheck(send, "tab", "東京", () => true)).rejects.toThrow("navigated");
  expect(calls.filter((method) => method === "Input.insertText")).toHaveLength(1);
  expect(calls.at(-1)).toBe("Runtime.releaseObject");
});
