import { EventType, IncrementalSource, type eventWithTime } from "@mirror/protocol";

type Node = Extract<eventWithTime, { type: EventType.FullSnapshot }>["data"]["node"];

// rrweb writes child snapshots into blank documents. Replaying the original srcdoc
// would navigate away from that document, and an opaque sandbox hides contentDocument.
// Only the local copy gets this policy. The outer replay sandbox also forbids scripts.
function inert<T extends object>(attributes: T): T {
  const copy = { ...attributes, sandbox: "allow-same-origin" };
  for (const key of Object.keys(copy)) {
    if (/^(src|srcdoc|rr_src|sandbox)$/i.test(key) && key !== "sandbox") {
      Reflect.deleteProperty(copy, key);
    }
  }
  return copy;
}

export function createFrameFilter() {
  const frames = new Set<number>();

  const visit = (node: Node): Node => {
    if (!node || !("childNodes" in node)) return node;
    let result = node;
    if ("tagName" in node && node.tagName.toLowerCase() === "iframe") {
      frames.add(node.id);
      result = { ...node, attributes: inert(node.attributes) };
    }
    let children: Node[] | undefined;
    for (const [i, child] of node.childNodes.entries()) {
      const next = visit(child);
      if (next !== child) (children ??= node.childNodes.slice())[i] = next;
    }
    return children ? { ...result, childNodes: children } : result;
  };

  function filter(event: eventWithTime): eventWithTime {
    if (event.type === EventType.FullSnapshot) {
      frames.clear();
      const node = visit(event.data.node);
      return node === event.data.node ? event : { ...event, data: { ...event.data, node } };
    }
    if (
      event.type !== EventType.IncrementalSnapshot ||
      event.data.source !== IncrementalSource.Mutation
    )
      return event;
    const data = event.data;
    for (const remove of data.removes) frames.delete(remove.id);
    if (!data.adds.length && !frames.size) return event;
    let changed = false;
    const adds = data.adds.map((add) => {
      const node = visit(add.node);
      if (node === add.node) return add;
      changed = true;
      return { ...add, node };
    });
    const attributes = data.attributes.map((update) => {
      if (!frames.has(update.id)) return update;
      changed = true;
      return { ...update, attributes: inert(update.attributes) };
    });
    return changed ? { ...event, data: { ...data, adds, attributes } } : event;
  }
  return { filter, reset: () => frames.clear() };
}
