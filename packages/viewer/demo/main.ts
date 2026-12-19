import type { Down, Up } from "@mirror/protocol";
import { createMirror } from "../src/mirror";
import { attachMirrorInput } from "../src/input";
import { EventPipeline } from "../src/pipeline";
import { createEchoFilter } from "../src/pipeline/echo";
import { createRebuildRestoreHooks } from "../src/rebuild-restore";
import { connectGateway } from "../src/ws";
import "@rrweb/replay/dist/style.css";
import "../src/app.css";
import "./lab.css";

type State = { revision: number; place: string; night: boolean; stamp: boolean; caption: string };
type Sample = { action: string; addedMs: number; clickToMirrorMs: number | null; passed: boolean };
const get = (id: string) => document.getElementById(id)!;
const host = get("mirror-host");
const status = get("sync");
const result = get("result");
const run = get("run") as HTMLButtonElement;
const download = get("export") as HTMLButtonElement;
const reference = get("reference") as HTMLImageElement;
const samples: Sample[] = [];
let tab = "";
let ready = false;
let running = false;
let delay = 0;
let source: State | undefined;
let local: State | undefined;
let pending: { sample: Sample; start: number; expected: State } | undefined;
let expiry = 0;
const matches = (a?: State, b?: State) =>
  !!a &&
  !!b &&
  a.revision === b.revision &&
  a.place === b.place &&
  a.night === b.night &&
  a.stamp === b.stamp &&
  a.caption === b.caption;

function refresh() {
  const equal = ready && matches(source, local);
  if (pending && equal && matches(local, pending.expected)) finish(true);
  status.dataset.match = String(equal);
  status.textContent = !ready || !source ? "Connecting" : equal ? "In sync" : "Syncing…";
  run.disabled = !equal || running || !!pending;
}

const events = new EventSource("/reference");
events.addEventListener(
  "frame",
  (event) => (reference.src = "data:image/jpeg;base64," + event.data),
);
events.addEventListener("state", (event) => {
  source = JSON.parse(event.data);
  refresh();
});
events.onerror = () => {
  source = undefined;
  refresh();
};

function readMirror(doc: Document) {
  const data = doc.body?.dataset;
  if (!data?.revision) return;
  local = {
    revision: Number(data.revision),
    place: doc.querySelector("h2")?.textContent ?? "",
    night: data.night === "true",
    stamp: data.stamp === "true",
    caption: doc.querySelector("p")?.textContent ?? "",
  };
  if (pending && matches(local, pending.expected) && pending.sample.clickToMirrorMs === null) {
    pending.sample.clickToMirrorMs = Math.round(performance.now() - pending.start);
  }
  refresh();
}

function finish(passed: boolean) {
  if (!pending) return;
  clearTimeout(expiry);
  const { sample } = pending;
  pending = undefined;
  sample.passed = passed;
  samples.push(sample);
  get("latency").textContent = String(sample.clickToMirrorMs ?? "—");
  download.disabled = false;
}

const destinations: Record<string, string> = {
  japan: "Mount Fuji",
  italy: "Capri",
  morocco: "Sahara",
};
function send(msg: Up) {
  if (!ready) return;
  if (msg.t === "ptr" && msg.kind === "up" && msg.button === 0) {
    const button = (
      mirror.getReplayer()?.getMirror().getNode(msg.nodeId) as Element | null
    )?.closest?.("button");
    // Only attribute a timing to a single isolated button press.
    if (pending) finish(false);
    if (button && local && matches(local, source)) {
      const expected = { ...local, revision: local.revision + 1 };
      const action = button.id;
      if (action === "night") expected.night = !local.night;
      else if (action === "stamp") expected.stamp = !local.stamp;
      else expected.place = destinations[action]!;
      pending = {
        sample: { action, addedMs: delay, clickToMirrorMs: null, passed: false },
        start: performance.now(),
        expected,
      };
      expiry = window.setTimeout(() => {
        finish(false);
        refresh();
      }, 5000);
      refresh();
    }
  }
  socket.send(msg);
}

const echo = createEchoFilter();
const mirror = createMirror({
  container: host,
  pipeline: new EventPipeline().use(echo).onReset(echo.reset),
  restoreHooks: createRebuildRestoreHooks().use(echo.restoreHook),
  requestResync: (tab, reason) => socket.send({ t: "resync-req", tab, reason }),
  onSnapshotApplied(snapshot) {
    if (snapshot.reason === "viewport") {
      socket.send({ t: "view-ack", tab: snapshot.tab, epoch: snapshot.epoch });
      ready = true;
      refresh();
    }
  },
  attachInteraction(tab, replayer) {
    const doc = replayer.iframe.contentDocument!;
    const detach = attachMirrorInput({
      replayer,
      tab,
      send,
      onEditableFocus: echo.setFocused,
      onEditableInput: echo.input,
      onKeyDown: echo.keyDown,
    });
    const observer = new MutationObserver(() => readMirror(doc));
    observer.observe(doc, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    readMirror(doc);
    return () => {
      observer.disconnect();
      detach();
    };
  },
});

function size() {
  if (!tab) return;
  ready = false;
  refresh();
  socket.send({ t: "view", tab, w: host.clientWidth, h: host.clientHeight, dpr: 1 });
}
new ResizeObserver(size).observe(host);

// Preserve ordering when the delay is reduced. A new snapshot supersedes queued deltas.
const queue: { msg: Down; due: number }[] = [];
let timer = 0;
function deliver() {
  while (queue.length && queue[0]!.due <= performance.now()) mirror.handle(queue.shift()!.msg);
  if (queue.length)
    timer = window.setTimeout(deliver, Math.ceil(queue[0]!.due - performance.now()));
}
const socket = connectGateway(
  (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws",
  (msg) => {
    if (msg.t === "snapshot") {
      clearTimeout(timer);
      queue.length = 0;
      local = undefined;
      if (msg.tab !== tab) {
        tab = msg.tab;
        size();
      }
    }
    if (msg.t === "delta" && (delay || queue.length)) {
      queue.push({ msg, due: performance.now() + delay });
      if (queue.length === 1) deliver();
    } else mirror.handle(msg);
  },
  {
    rttIntervalMs: 1000,
    onRttSample(ms) {
      mirror.observeRtt(ms);
      get("rtt").textContent = String(Math.round(ms));
    },
    onStateChange(state) {
      if (state === "closed") {
        tab = "";
        ready = false;
        finish(false);
        refresh();
      }
    },
  },
);

const choices = document.querySelectorAll<HTMLButtonElement>("[data-ms]");
for (const choice of choices)
  choice.onclick = () => {
    delay = Number(choice.dataset.ms);
    for (const other of choices) other.setAttribute("aria-pressed", String(other === choice));
  };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
run.onclick = async () => {
  running = true;
  host.inert = true;
  result.removeAttribute("data-pass");
  for (const choice of choices) choice.disabled = true;
  refresh();
  const steps = ["italy", "night", "stamp", "morocco", "japan"];
  try {
    for (const [i, id] of steps.entries()) {
      result.textContent = i + 1 + " / " + steps.length;
      const replay = mirror.getReplayer()!;
      const button = replay.iframe.contentDocument!.getElementById(id)!;
      const rect = button.getBoundingClientRect();
      const count = samples.length;
      for (const kind of ["down", "up"] as const) {
        send({
          t: "ptr",
          tab,
          kind,
          nodeId: replay.getMirror().getId(button),
          rx: 0.5,
          ry: 0.5,
          vx: rect.left + rect.width / 2,
          vy: rect.top + rect.height / 2,
          button: 0,
          buttons: kind === "down" ? 1 : 0,
          mods: 0,
          clicks: 1,
        });
      }
      while (pending) await wait(30);
      if (!samples[count]?.passed) throw new Error("No matching update for " + id);
      await wait(400);
    }
    result.dataset.pass = "true";
    result.textContent = "5 / 5 passed";
  } catch (error) {
    console.error(error);
    result.dataset.pass = "false";
    result.textContent = "Failed at " + result.textContent;
  } finally {
    running = false;
    host.inert = false;
    for (const choice of choices) choice.disabled = false;
    refresh();
  }
};
download.onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(samples, null, 2)], { type: "application/json" }),
  );
  a.download = "remote-browser.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
