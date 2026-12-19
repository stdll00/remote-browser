/* AudioWorklet runs on the render thread. Batch mono samples before posting to the UI. */
class MicrophoneProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.size = options.processorOptions.frameSamples;
    this.buffer = new Uint8Array(this.size * 2);
    this.offset = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      const value = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
      this.buffer[this.offset++] = value & 255;
      this.buffer[this.offset++] = value >> 8;
      if (this.offset === this.buffer.length) {
        this.port.postMessage(this.buffer, [this.buffer.buffer]);
        this.buffer = new Uint8Array(this.size * 2);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("remote-mic", MicrophoneProcessor);
