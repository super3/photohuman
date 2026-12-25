// The sound card of a film. The talker plays into it as into the real one (it offers the same few functions of an AudioContext), but its clock is the film's: it moves on by one picture at a time,
// however long that picture took to draw. What was played, and when, is written down and mixed at the end.
const RATE = 48000, nothing = () => Promise.resolve();
class Knob { constructor() { this.value = 1; this.log = []; } setValueAtTime(v, t) { this.log.push(['setValueAtTime', v, t]); return this; } linearRampToValueAtTime(v, t) { this.log.push(['linearRampToValueAtTime', v, t]); return this; } cancelScheduledValues() { return this; } }
class Plug { connect(to) { this.to = to; return to; } disconnect() { } }

export class FilmSound {
  constructor() { this.t = 0; this.sampleRate = RATE; this.state = 'running'; this.destination = new Plug(); this.baseLatency = this.outputLatency = 0; this.played = []; this.resume = this.suspend = this.close = nothing; }
  get currentTime() { return this.t; }
  createGain() { const n = new Plug(); n.gain = new Knob(); return n; }
  createBuffer(numberOfChannels, length, sampleRate) { return new AudioBuffer({ numberOfChannels, length, sampleRate }); }
  createBufferSource() { const n = new Plug(); n.start = (at = 0, from = 0) => { this.played.push(n); n.at = Math.max(at, this.t); n.from = from; n.end = n.at + n.buffer.duration - from; }; n.stop = (t = this.t) => { n.end = Math.min(n.end ?? 0, t); }; return n; }
  decodeAudioData(data, ok, no) { const p = new OfflineAudioContext(1, 1, RATE).decodeAudioData(data); p.then(ok, no); return p; }
  /** The second at which everything queued so far will be over, 0 if there is nothing. */
  get end() { return this.played.reduce((m, n) => Math.max(m, n.end), 0); }
  /** All of it as one channel, from second a to second b, or null if nothing was played in that time. */
  async mix(a, b) {
    const L = this.played.filter(n => n.end > a && n.at < b && n.end > n.at); if (!L.length || b <= a) return null; const c = new OfflineAudioContext(1, Math.round((b - a) * RATE), RATE);
    for (const n of L) { const s = c.createBufferSource(), late = Math.max(0, a - n.at); s.buffer = n.buffer; let end = s; for (let k = n.to; k && k !== this.destination; k = k.to) { const g = c.createGain(); g.gain.value = k.gain.value; for (const [f, v, t] of k.gain.log) g.gain[f](v, Math.max(0, t - a)); end.connect(g); end = g; } end.connect(c.destination); s.start(Math.max(0, n.at - a), n.from + late, n.end - n.at - late); }
    const x = (await c.startRendering()).getChannelData(0), e = Math.min(x.length, 480); for (let k = 0; k < e; k++) x[x.length - 1 - k] *= k / e; return x; // the last hundredth of a second fades, or a film that was cut short would end with a click
  }
}
export { RATE };
