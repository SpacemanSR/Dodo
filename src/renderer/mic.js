/* Runs beside the page while you hold the key: hands over what the microphone hears in short pieces. Keeps nothing. */
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(800); this.n = 0; }
  process(inputs) {
    const x = inputs[0] && inputs[0][0];
    if (x) for (let i = 0; i < x.length; i++) { this.b[this.n++] = x[i]; if (this.n === this.b.length) { this.port.postMessage(this.b.slice()); this.n = 0; } }
    return true;
  }
}
registerProcessor('mic', Mic);
