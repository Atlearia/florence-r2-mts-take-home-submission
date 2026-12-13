// Batch mono microphone samples into 20 ms frames on the audio thread.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(320);
    this.index = 0;
  }
  process(inputs) {
    const channel = inputs[0][0];
    if (channel) {
      for (const sample of channel) {
        this.frame[this.index++] = Math.max(-32768, Math.min(32767, sample * 32768));
        if (this.index === this.frame.length) {
          this.port.postMessage(this.frame);
          this.index = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('florence-capture', Capture);
