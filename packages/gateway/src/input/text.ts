import type { CdpSend } from "../types";

// Keep old and new field values inside Chrome. The gateway receives only a
// temporary function handle and a boolean. Never guess a field from coordinates.
const CAPTURE_EDITOR = `(() => {
  let field = document.activeElement;
  while (field) {
    const nested = field.shadowRoot?.activeElement ?? field.contentDocument?.activeElement;
    if (!nested) break;
    field = nested;
  }
  if (!field || field.disabled || field.readOnly) return null;
  const scalar = field.localName === 'textarea' || field.localName === 'input' &&
    ['text','search','tel','url','email','password','number'].includes(field.type);
  if (!scalar && !field.isContentEditable) return null;
  const read = () => scalar ? field.value : field.innerText;
  const before = read();
  const start = scalar ? field.selectionStart : null;
  const end = scalar ? field.selectionEnd : null;
  return (insert) => {
    if (!field.isConnected) return false;
    const after = read();
    if (start != null && end != null)
      return after === before.slice(0, start) + insert + before.slice(end);
    return after !== before && after.includes(insert);
  };
})()`;

export async function insertAndCheck(
  send: CdpSend,
  session: string,
  insert: string,
  authorized: () => boolean,
): Promise<boolean> {
  if (!insert) return false;
  const { frameTree } = (await send(session, "Page.getFrameTree")) as {
    frameTree: { frame: { id: string } };
  };
  const { executionContextId } = (await send(session, "Page.createIsolatedWorld", {
    frameId: frameTree.frame.id,
    worldName: "mirror-text",
  })) as { executionContextId: number };
  const capture = (await send(session, "Runtime.evaluate", {
    contextId: executionContextId,
    expression: CAPTURE_EDITOR,
    returnByValue: false,
  })) as { result?: { objectId?: string; type: string }; exceptionDetails?: unknown };
  const objectId = capture.result?.objectId;
  if (!objectId) return false;
  try {
    if (capture.exceptionDetails || capture.result?.type !== "function" || !authorized())
      return false;
    await send(session, "Input.insertText", { text: insert });
    const result = (await send(session, "Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: "function (text) { return this(text); }",
      arguments: [{ value: insert }],
      returnByValue: true,
    })) as { result?: { value?: unknown } };
    return result.result?.value === true;
  } finally {
    await send(session, "Runtime.releaseObject", { objectId }).catch(() => undefined);
  }
}
