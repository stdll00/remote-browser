// The client only accepts known postcard fields. Never forward markup, selectors or scripts.
const get = (id) => document.getElementById(id);
const frame = get("app");
const status = get("status");
const choices = ["japan", "italy", "morocco", "night", "stamp"];
let peer, channel, signal, host, heartbeat, pingTime, waiting;
let lastState;
let localOnly = false;
function transmit(message) {
  if (localOnly) signal.postMessage({ local: message });
  else if (channel?.readyState === "open") channel.send(JSON.stringify(message));
}
function publish() {
  const doc = frame.contentDocument;
  const read = (selector) => doc.querySelector(selector).textContent;
  const { place, night, stamp, revision } = doc.body.dataset;
  transmit({
    type: "state",
    revision,
    place,
    night,
    stamp,
    country: read("small"),
    caption: read("p"),
    theme: read("#night span"),
    mark: read("#stamp span"),
  });
}
function receive(message) {
  const doc = frame.contentDocument;
  if (message.type === "ping") {
    transmit({ type: "pong" });
    return;
  }
  if (message.type === "pong" && pingTime !== undefined) {
    get("rtt").textContent = Math.round(performance.now() - pingTime) + " ms RTT";
    pingTime = undefined;
    return;
  }
  if (host) {
    if (message.type === "click" && choices.includes(message.id))
      doc.getElementById(message.id).click();
    if (message.type === "input" && typeof message.text === "string") {
      const input = doc.querySelector("input");
      input.value = message.text.slice(0, 36);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  } else if (message.type === "state") {
    const { place, night, stamp, country, caption, theme, mark, revision } = message;
    if (
      !["Mount Fuji", "Capri", "Sahara"].includes(place) ||
      ![night, stamp].every((value) => ["true", "false"].includes(value)) ||
      ![country, caption, theme, mark, revision].every(
        (value) => typeof value === "string" && value.length <= 36,
      )
    )
      return;
    Object.assign(doc.body.dataset, { place, night, stamp, revision });
    const set = (selector, value) => (doc.querySelector(selector).textContent = value);
    set("h2", place);
    set("small", country);
    set("p", caption);
    set("#night span", theme);
    set("#stamp span", mark);
    for (const button of doc.querySelectorAll("nav button"))
      button.setAttribute("aria-pressed", String(button.textContent.trim() === place));
    const input = doc.querySelector("input");
    if (doc.activeElement !== input || input.value === lastState) input.value = caption;
    lastState = caption;
    get("stage").hidden = false;
  }
}
function disconnect(text) {
  clearTimeout(waiting);
  clearInterval(heartbeat);
  if (localOnly) {
    signal.postMessage({ close: true });
    localOnly = false;
  }
  signal?.close();
  if (channel) channel.onclose = null;
  if (peer) peer.onconnectionstatechange = null;
  peer?.close();
  status.textContent = text;
  get("rtt").textContent = "";
  get("stage").hidden = true;
  get("setup").hidden = true;
  get("hint").textContent = "Return to the start to make a fresh connection.";
  get("stop").textContent = "Start over";
  get("stop").onclick = () => location.replace(location.pathname);
}

function connected() {
  if (!localOnly) signal?.close();
  clearTimeout(waiting);
  status.textContent = localOnly ? "Local tabs · no WebRTC" : "WebRTC connected";
  get("setup").hidden = true;
  get("input").value = get("output").value = "";
  get("hint").textContent = host
    ? "The client can edit this postcard. Your changes appear in both browsers."
    : "Edit the postcard here. The host browser processes your changes.";
  if (host) publish();
  const ping = () => {
    pingTime = performance.now();
    transmit({ type: "ping" });
  };
  ping();
  heartbeat = setInterval(ping, 2000);
}
function attach(data) {
  channel = data;
  data.onopen = connected;
  data.onmessage = (event) => {
    if (typeof event.data !== "string" || event.data.length > 1024) return;
    try {
      receive(JSON.parse(event.data));
    } catch {
      disconnect("Invalid message");
    }
  };
  data.onclose = () => disconnect("Disconnected");
}
async function setup(isHost) {
  host = isHost;
  get("start").hidden = true;
  get("session").hidden = false;
  get("role").textContent = host ? "Host browser" : "Client browser";
  status.textContent = "Connecting…";
  get("stage").hidden = !host;
  if (!window.RTCPeerConnection) throw new Error("WebRTC unavailable");
  peer = new RTCPeerConnection({ iceServers: [] });
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === "failed") disconnect("No network path");
  };
  if (!host) peer.ondatachannel = (event) => attach(event.channel);
  get("stop").onclick = () => disconnect("Disconnected");
  // The two roles load different documents. Only the host runs Postcard Studio.
  if (!host) frame.setAttribute("sandbox", "allow-same-origin");
  await new Promise((resolve) => {
    frame.onload = resolve;
    frame.src = host ? "postcard.html" : "mirror.html";
  });
  if (host) {
    frame.contentWindow.reportPostcard = publish;
    attach(peer.createDataChannel("postcard"));
  } else {
    const doc = frame.contentDocument;
    doc.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (button) transmit({ type: "click", id: button.id });
    });
    const input = doc.querySelector("input");
    input.addEventListener("input", () => transmit({ type: "input", text: input.value }));
    input.addEventListener("blur", () => {
      if (lastState !== undefined) input.value = lastState;
    });
  }
}
async function describe() {
  await peer.setLocalDescription(host ? await peer.createOffer() : await peer.createAnswer());
  if (peer.iceGatheringState !== "complete")
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 6000);
      peer.onicegatheringstatechange = () => {
        if (peer.iceGatheringState === "complete") {
          clearTimeout(timer);
          resolve();
        }
      };
    });
  if (!peer.localDescription.sdp.includes("a=candidate:")) {
    if (!signal) throw new Error("No ICE candidates");
    return null;
  }
  return { type: peer.localDescription.type, sdp: peer.localDescription.sdp };
}
function guard(task) {
  return async () => {
    try {
      await task();
    } catch (error) {
      console.warn(error.name);
      disconnect(
        ["WebRTC unavailable", "No ICE candidates", "Popup blocked"].includes(error.message)
          ? error.message
          : "Could not connect",
      );
    }
  };
}
function deadline() {
  waiting = setTimeout(() => disconnect("Connection timed out"), 30000);
}
// Give managed browsers with no ICE candidates a clearly labelled local-only mode.
function useLocalTabs() {
  localOnly = true;
  peer.onconnectionstatechange = null;
  if (channel) channel.onclose = null;
  peer.close();
  connected();
}
async function pair(id, isHost) {
  signal = new BroadcastChannel("postcard-" + id);
  const ready = setup(isHost);
  signal.onmessage = (event) =>
    guard(async () => {
      await ready;
      if (localOnly) {
        if (event.data.close) disconnect("Disconnected");
        else if (event.data.local) receive(event.data.local);
        return;
      }
      if (event.data === "local") {
        useLocalTabs();
      } else if (host && event.data === "ready") {
        const offer = await describe();
        signal.postMessage(offer ?? "local");
        if (!offer) useLocalTabs();
      } else if (!host && event.data.type === "offer") {
        await peer.setRemoteDescription(event.data);
        const answer = await describe();
        signal.postMessage(answer ?? "local");
        if (!answer) useLocalTabs();
      } else if (host && event.data.type === "answer") await peer.setRemoteDescription(event.data);
    })();
  await ready;
  if (!localOnly) deadline();
  if (!host) signal.postMessage("ready");
}
get("pair").onclick = guard(async () => {
  const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
  const opened = window.open(location.pathname + "#client=" + id, "_blank");
  if (!opened) throw new Error("Popup blocked");
  opened.opener = null;
  await pair(id, true);
});
const link = location.hash.match(/^#client=([0-9-]{7,45})$/);
if (link) {
  history.replaceState(null, "", location.pathname);
  guard(() => pair(link[1], false))();
}

async function showCode() {
  get("output").value = btoa(JSON.stringify(await describe()));
  get("outbox").hidden = false;
}
get("copy").onclick = async () => {
  get("output").select();
  try {
    await navigator.clipboard.writeText(get("output").value);
    get("copy").textContent = "Copied";
  } catch {
    get("copy").textContent = "Select and copy the code";
  }
};
async function manual(isHost) {
  await setup(isHost);
  get("setup").hidden = false;
  status.textContent = "Waiting for peer";
  get("step").textContent = host
    ? "Send your code to the client. Paste their reply below."
    : "Paste the host’s code to generate your reply.";
  if (host) await showCode();
  get("apply").textContent = host ? "Connect" : "Create reply";
  get("apply").onclick = async () => {
    try {
      const code = JSON.parse(atob(get("input").value.trim()));
      if (code.type !== (host ? "answer" : "offer") || typeof code.sdp !== "string")
        throw new Error();
      await peer.setRemoteDescription({ type: code.type, sdp: code.sdp });
    } catch {
      status.textContent = "Check the other browser’s code";
      return;
    }
    get("inbox").hidden = true;
    if (host) {
      deadline();
      status.textContent = "Connecting…";
    } else {
      get("step").textContent = "Send this reply back to the host to finish connecting.";
      await guard(showCode)();
    }
  };
}
get("host").onclick = guard(() => manual(true));
get("join").onclick = guard(() => manual(false));
