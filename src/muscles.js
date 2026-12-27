// Muscle view and bones view: the little that is there before anybody has looked. Everything else (src/muscles/, src/materials/muscle.js, assets/anatomy/) is fetched with the first look.
export const VIEWS = ['skin', 'muscles', 'bones'];
export async function create(engine) { return engine.addModule(new Muscles(engine)); }
class Muscles {
  constructor(engine) { this.engine = engine; this.wish = 'skin'; this.busy = false; this.broken = this.parts = this.job = this.own = null; this.rest = new Float32Array(100).fill(.03); this.ears = []; engine.setView = (view, o) => this.show(view, o); }
  /** Effort of the muscles, 0 to 1: number of the group (assets/anatomy/groups.csv) x 2, + 1 on the person's right. Comes from the movement; without one, the little that standing takes. Whoever writes it here has the last word, null gives it back. */
  get effort() { return this.own || this.engine.motion?.effort || this.rest; } set effort(e) { this.own = e; }
  /** f(this) runs whenever wish (the view asked for), busy (it is on its way) or broken changes. */
  on(f) { this.ears.push(f); f(this); } _say() { for (const f of this.ears) f(this); }
  /** Fetches the code and lets the shaders compile: when the pointer comes near a switch. */
  warm() { return this.parts ||= import('./muscles/look.js').then(m => new m.Look(this.engine, this)).catch(e => { this.parts = null; throw e; }); }
  /** 'skin', 'muscles' or 'bones'. Resolves when it is on screen; the picture goes on meanwhile. now: without the short fade. */
  show(view, { now = false } = {}) {
    if (!VIEWS.includes(view)) throw new Error('no view is called ' + view); if (view !== 'skin' && this.broken) return Promise.reject(this.broken); this.wish = view; const still = async () => { while (this.engine.photo) await new Promise(r => setTimeout(r, 60)); return this.wish === view; } /* a photo is finished in the view it was begun in */, go = async () => {
      if (view === 'skin') { if (await still()) { this.busy = false; this.look?.show(view, now); this._say(); } return; }
      try { const L = this.look = await this.warm(); if (!L.done) { this.busy = true; this._say(); } await L.ready(); if (await still()) L.show(view, now); }
      catch (e) { if (/^Shader /.test(e.message)) return this.fail(e), Promise.reject(e); if (this.wish === view) this.wish = this.engine.view; throw e; } finally { if (this.wish === view || this.wish === 'skin') this.busy = false; this._say(); }
    }; return this.job = go();
  }
  /** This graphics chip cannot draw it: back to the skin, and no more switches. */
  fail(e) { console.warn('muscles: ' + (e.stack || e)); this.broken = e; this.wish = 'skin'; this.busy = false; this.look?.show('skin', true); this.look?.leave(); this.look = null; this._say(); }
  /** Whoever wants a finished picture waits for it. */
  async ready() { try { await this.job; if (this.engine.view !== 'skin') await this.look.ready(); } catch { } }
}
