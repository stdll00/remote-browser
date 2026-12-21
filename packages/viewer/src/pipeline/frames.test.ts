import { expect, it } from "vitest";
import { EventType, IncrementalSource, type eventWithTime } from "@mirror/protocol";
import { createFrameFilter } from "./frames";

it("keeps sandboxed frame documents writable only by the replayer, including attribute updates", () => {
  const { filter, reset } = createFrameFilter();
  const attributes = {
    src: "/file",
    srcdoc: "<script>run()</script>",
    sandbox: "allow-scripts",
    title: "widget",
  };
  const frame = { id: 7, type: 2, tagName: "iframe", attributes, childNodes: [] };
  const snapshot = {
    type: EventType.FullSnapshot,
    timestamp: 1,
    data: { node: { id: 1, type: 0, childNodes: [frame] } },
  } as unknown as eventWithTime;
  const safe = { sandbox: "allow-same-origin", title: "widget" };
  expect(filter(snapshot).data).toMatchObject({ node: { childNodes: [{ attributes: safe }] } });
  expect(attributes.sandbox).toBe("allow-scripts");
  const mutation = (adds: unknown[]) =>
    ({
      type: EventType.IncrementalSnapshot,
      timestamp: 2,
      data: {
        source: IncrementalSource.Mutation,
        adds,
        removes: [],
        texts: [],
        attributes: [
          { id: 7, attributes },
          { id: 8, attributes: { src: "icon.png" } },
        ],
      },
    }) as eventWithTime;
  const update = mutation([]);
  const expected = [
    { id: 7, attributes: safe },
    { id: 8, attributes: { src: "icon.png" } },
  ];
  expect((filter(update).data as { attributes: unknown[] }).attributes).toEqual(expected);
  reset();
  expect(filter(update)).toBe(update);
  expect(filter(mutation([{ node: frame }])).data).toMatchObject({
    adds: [{ node: { attributes: safe } }],
    attributes: expected,
  });
});
