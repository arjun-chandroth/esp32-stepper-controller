// Runs in a 16 kHz AudioContext. The output remains silent.
class CommandMicrophone extends AudioWorkletProcessor {
  preRoll = [];
  samples = [];
  voicedFrames = 0;
  quietSamples = 0;

  process(inputs) {
    const frame = inputs[0]?.[0];
    if (!frame) return true;

    const power = frame.reduce((sum, value) => sum + value * value, 0) / frame.length;
    const voiced = power > 0.000045;
    if (!this.samples.length) {
      this.preRoll.push(frame.slice());
      if (this.preRoll.length > 32) this.preRoll.shift();
      this.voicedFrames = voiced ? this.voicedFrames + 1 : 0;
      if (this.voicedFrames < 3) return true;
      this.samples = this.preRoll;
      this.preRoll = [];
    } else {
      this.samples.push(frame.slice());
    }

    this.quietSamples = voiced ? 0 : this.quietSamples + frame.length;
    if (this.quietSamples >= 10400 || this.samples.length >= 1000) {
      const length = this.samples.reduce((total, samples) => total + samples.length, 0);
      const pcm = new DataView(new ArrayBuffer(length * 2));
      let offset = 0;
      for (const samples of this.samples) {
        for (const sample of samples) {
          pcm.setInt16(offset, Math.max(-1, Math.min(1, sample)) * 32767, true);
          offset += 2;
        }
      }
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
      this.samples = [];
      this.voicedFrames = 0;
      this.quietSamples = 0;
    }
    return true;
  }
}

registerProcessor("command-microphone", CommandMicrophone);
