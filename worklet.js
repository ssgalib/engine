// Ported with permission from keir.is/revving by @probabletrain (https://x.com/probabletrain).
import { EngineSynth } from "./synth.js";
class EngineProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.synth = null;
    this.blocks = 0;
    this.port.onmessage = (event) => {
      let msg = event.data;
      if (msg.type === "params") {
        if (this.synth) {
          this.synth.setParams(msg.params, msg.swap);
        } else {
          this.synth = new EngineSynth(sampleRate, msg.params);
        }
      } else {
        if (msg.type === "controls" && this.synth) {
          this.synth.setControls(msg.controls);
        }
      }
    };
  }
  process(inputs, outputs) {
    let channels = outputs[0];
    if (!channels || channels.length === 0) {
      return true;
    }
    if (!this.synth) {
      for (let channel of channels) {
        channel.fill(0);
      }
      return true;
    }
    this.synth.process(channels[0], channels[1] ?? channels[0]);
    for (let c = 2; c < channels.length; c++) {
      channels[c].set(channels[c & 1]);
    }
    if (++this.blocks % 4 === 0) {
      this.port.postMessage({ type: "state", state: this.synth.getState() });
    }
    return true;
  }
}
registerProcessor("engine", EngineProcessor);
