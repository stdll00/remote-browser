import { MIC_SAMPLE_RATE, MIC_FRAME_SAMPLES, type MicMessage } from "@mirror/protocol";

/** Installed before site scripts. No device is opened on the host. */
export function installMicrophone(): (value: unknown) => boolean {
  const devices = navigator.mediaDevices;
  if (!isSecureContext || !devices?.getUserMedia || !window.AudioContext) return () => false;
  const nativeCapture = devices.getUserMedia.bind(devices);
  const enumerate = devices.enumerateDevices.bind(devices);
  const mic = {
    kind: "audioinput" as const,
    deviceId: "remote-browser-mic",
    groupId: "remote-browser",
    label: "Remote Browser microphone",
  };
  let stream: string | undefined;
  let context: AudioContext | undefined;
  let destination: MediaStreamAudioDestinationNode | undefined;
  let nextTime = 0;
  let expiry: number | undefined;
  const tracks = new Set<MediaStreamTrack>();

  function stop() {
    if (!stream) return;
    stream = undefined;
    clearTimeout(expiry);
    for (const track of tracks) track.stop();
    tracks.clear();
    destination?.stream.getTracks().forEach((track) => track.stop());
    destination = undefined;
    void context?.close();
    context = undefined;
    nextTime = 0;
    devices.dispatchEvent(new Event("devicechange"));
  }

  // Keep the native path for calls unrelated to a shared audio input.
  devices.getUserMedia = async (constraints) => {
    if (!stream || !constraints?.audio) return nativeCapture(constraints);
    if (constraints.video) throw new DOMException("Audio only", "NotSupportedError");
    if (!context) {
      context = new AudioContext({ sampleRate: MIC_SAMPLE_RATE });
      destination = context.createMediaStreamDestination();
      destination.channelCount = 1;
    }
    void context.resume();
    for (const track of tracks) if (track.readyState === "ended") tracks.delete(track);
    const input = destination!.stream.clone();
    for (const track of input.getAudioTracks()) tracks.add(track);
    return input;
  };
  devices.enumerateDevices = async () => {
    const list = await enumerate();
    if (!stream) return list;
    return [{ ...mic, toJSON: () => ({ ...mic }) }, ...list.filter((d) => d.kind !== "audioinput")];
  };
  window.addEventListener("pagehide", stop);

  return (value) => {
    const msg = value as MicMessage;
    if (msg.action === "start") {
      const policy = (
        document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } }
      ).featurePolicy;
      if (msg.origin !== location.origin || policy?.allowsFeature("microphone") === false)
        return false;
      stop();
      stream = msg.stream;
      devices.dispatchEvent(new Event("devicechange"));
    } else if (!stream || stream !== msg.stream) {
      return false;
    } else if (msg.action === "stop") {
      stop();
      return true;
    } else if (msg.action === "audio" && context && destination && context.state === "running") {
      // Drop late bursts and anything before the app opens the input.
      const now = context.currentTime;
      if (nextTime < now + 0.16) {
        const bytes = atob(msg.pcm);
        const buffer = context.createBuffer(1, MIC_FRAME_SAMPLES, MIC_SAMPLE_RATE);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) {
          const word = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
          samples[i] = ((word << 16) >> 16) / 32768;
        }
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(destination);
        const start = nextTime < now ? now + 0.06 : nextTime;
        source.start(start);
        nextTime = start + buffer.duration;
      }
    }
    clearTimeout(expiry);
    expiry = window.setTimeout(stop, 5000);
    return true;
  };
}
