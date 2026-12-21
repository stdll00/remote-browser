import { MIC_SAMPLE_RATE, SOUND_FRAME_SAMPLES, SOUND_PACKET_LENGTH } from "@mirror/protocol";

// Create and resume inside the toolbar gesture, even if the first remote track
// will not exist until the site answers a call.
export function createSoundOutput(
  toggle: (enabled: boolean) => void,
  update: (state: "off" | "on" | "error") => void,
) {
  let context: AudioContext | undefined;
  let next = 0;
  function stop(error = false) {
    if (!context) return;
    const previous = context;
    context = undefined;
    next = 0;
    toggle(false);
    void previous.close();
    update(error ? "error" : "off");
  }
  return {
    stop,
    toggle() {
      if (context) return stop();
      try {
        const current = new AudioContext({ latencyHint: "interactive" });
        context = current;
        update("on");
        void current.resume().then(
          () => {
            if (context === current) toggle(true);
          },
          () => {
            if (context === current) stop(true);
          },
        );
      } catch {
        if (context) stop(true);
        else update("error");
      }
    },
    receive(pcm: string | null) {
      if (!context) return;
      if (pcm === null) return stop(true);
      const now = context.currentTime;
      if (context.state !== "running" || pcm.length !== SOUND_PACKET_LENGTH || next > now + 0.16)
        return;
      const bytes = atob(pcm);
      if (bytes.length !== SOUND_FRAME_SAMPLES * 2) return;
      const buffer = context.createBuffer(1, SOUND_FRAME_SAMPLES, MIC_SAMPLE_RATE);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        const word = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
        samples[i] = ((word << 16) >> 16) / 32768;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const start = next <= now ? now + 0.045 : next;
      source.start(start);
      next = start + buffer.duration;
    },
  };
}
