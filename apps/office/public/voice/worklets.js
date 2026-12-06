/*
 * The audio thread of a spoken conversation (apps/office/src/features/agents/ui/talk/duplex/audio.ts loads this file
 * as an AudioWorklet module). Two processors:
 *
 *   voice-capture  microphone -> frames of 3200 samples at 24 kHz, 16 bit, posted to the page
 *                  (processorOptions.frameSamples: shorter frames where every 100 ms count)
 *   voice-playout  frames from the page -> loudspeaker, through a small buffer that rides out the network
 *                  ("clear": silence at once; "gain": quieter or back to full, without a click)
 *
 * The conversation's format is fixed (24 kHz mono); the context runs at 24 kHz wherever the browser allows it.
 * Where it does not, both processors convert by linear interpolation. Plain JavaScript: a worklet has no bundler.
 */

const RATE = 24000;
const FRAME = 3200;
/** How often the page is told how loud it is, in seconds. */
const LEVEL_SECONDS = 0.05;

/** A change of loudness takes this long: fast enough to be at once, slow enough not to click. */
const GAIN_SECONDS = 0.04;

class VoiceCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const settings = (options && options.processorOptions) || {};
    this.size = settings.frameSamples || FRAME;
    this.frame = new Int16Array(this.size);
    this.filled = 0;
    this.sum = 0;
    /** Position of the next output sample in the input, in input samples; negative: between two blocks. */
    this.position = 0;
    this.last = 0;
    this.step = sampleRate / RATE;
  }

  push(sample) {
    const clipped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
    this.frame[this.filled] = Math.round(clipped * 32767);
    this.sum += clipped * clipped;
    this.filled += 1;
    if (this.filled < this.size) return;
    const pcm = this.frame.buffer;
    this.port.postMessage({ type: "frame", pcm, level: Math.sqrt(this.sum / this.size) }, [pcm]);
    this.frame = new Int16Array(this.size);
    this.filled = 0;
    this.sum = 0;
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input || !input.length) return true;
    if (this.step === 1) {
      for (let index = 0; index < input.length; index += 1) this.push(input[index]);
      return true;
    }
    while (this.position < input.length) {
      const whole = Math.floor(this.position);
      const before = whole < 0 ? this.last : input[whole];
      const after = whole + 1 < input.length ? input[whole + 1] : input[input.length - 1];
      this.push(before + (after - before) * (this.position - whole));
      this.position += this.step;
    }
    this.position -= input.length;
    this.last = input[input.length - 1];
    return true;
  }
}

class VoicePlayout extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const settings = (options && options.processorOptions) || {};
    /** Playing begins once this much is waiting, and begins again after the buffer ran dry. */
    this.startAt = settings.startSamples || 2 * FRAME;
    /** More than this waiting means the conversation lags behind: the oldest audio is dropped. */
    this.mostWaiting = settings.mostSamples || 5 * FRAME;
    this.size = 16 * FRAME;
    this.ring = new Float32Array(this.size);
    this.read = 0;
    this.waiting = 0;
    this.playing = false;
    /** Read position between two samples, where the context does not run at 24 kHz. */
    this.fraction = 0;
    this.step = RATE / sampleRate;
    this.sum = 0;
    this.count = 0;
    this.reportEvery = Math.round(sampleRate * LEVEL_SECONDS);
    this.dropped = 0;
    this.gain = 1;
    this.wanted = 1;
    this.gainStep = 1 / (sampleRate * GAIN_SECONDS);
    this.port.onmessage = (event) => {
      const message = event.data;
      if (message.type === "frame") this.take(new Int16Array(message.pcm));
      if (message.type === "clear") {
        this.waiting = 0;
        this.playing = false;
      }
      if (message.type === "gain") this.wanted = Math.min(1, Math.max(0, Number(message.value) || 0));
    };
  }

  take(samples) {
    let write = (this.read + this.waiting) % this.size;
    for (let index = 0; index < samples.length; index += 1) {
      this.ring[write] = samples[index] / 32768;
      write = (write + 1) % this.size;
    }
    this.waiting += samples.length;
    if (this.waiting > this.mostWaiting) {
      const skip = this.waiting - this.startAt;
      this.read = (this.read + skip) % this.size;
      this.waiting -= skip;
      this.dropped += skip;
    }
    if (!this.playing && this.waiting >= this.startAt) this.playing = true;
  }

  process(_inputs, outputs) {
    const output = outputs[0] && outputs[0][0];
    if (!output) return true;
    for (let index = 0; index < output.length; index += 1) {
      let sample = 0;
      if (this.playing && this.waiting > 1) {
        const here = this.ring[this.read];
        const next = this.ring[(this.read + 1) % this.size];
        sample = here + (next - here) * this.fraction;
        this.fraction += this.step;
        const taken = Math.floor(this.fraction);
        this.fraction -= taken;
        this.read = (this.read + taken) % this.size;
        this.waiting -= taken;
      } else if (this.playing) {
        // Ran dry: wait until enough is there again instead of stuttering sample by sample.
        this.playing = false;
      }
      if (this.gain !== this.wanted) this.gain = this.gain < this.wanted ? Math.min(this.wanted, this.gain + this.gainStep) : Math.max(this.wanted, this.gain - this.gainStep);
      sample *= this.gain;
      output[index] = sample;
      this.sum += sample * sample;
    }
    for (let channel = 1; channel < outputs[0].length; channel += 1) outputs[0][channel].set(output);
    this.count += output.length;
    if (this.count >= this.reportEvery) {
      this.port.postMessage({ type: "level", level: Math.sqrt(this.sum / this.count), waiting: this.waiting, dropped: this.dropped });
      this.sum = 0;
      this.count = 0;
    }
    return true;
  }
}

registerProcessor("voice-capture", VoiceCapture);
registerProcessor("voice-playout", VoicePlayout);
