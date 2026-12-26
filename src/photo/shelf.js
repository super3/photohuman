// Keeps people made from photos on this device (IndexedDB). Two stores: small cards for the picker, read at start, and the heavy parts, read when a person is chosen.
// Never the photo itself. Pictures are stored as plain bytes: some browsers lose or refuse Blobs in private windows.
// The app's first name stays in this key: changing it would lose what visitors have saved.
const NAME = 'visage.people', V = 1, wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error || new Error('storage')); });
const pack = async b => b ? { buf: await b.arrayBuffer(), type: b.type } : null, blob = p => p ? new Blob([p.buf], { type: p.type }) : null;
export class Shelf {
  constructor() { this.state = 'ok'; this.db = null; }
  /** Opens the database once; blocked or hanging storage counts as none. */
  open() {
    return this.db ||= new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('no answer')), 6000); let r; try { r = indexedDB.open(NAME, V); } catch (e) { clearTimeout(t); return no(e); }
      r.onupgradeneeded = () => { for (const s of ['cards', 'bodies']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
      r.onerror = () => { clearTimeout(t); no(r.error); }; r.onsuccess = () => { clearTimeout(t); const d = r.result; d.onversionchange = () => { d.close(); this.db = null; }; d.onclose = () => { this.db = null; }; ok(d); };
    }).catch(e => { this.state = 'blocked'; this.db = null; throw e; });
  }
  async _tx(stores, mode, f) {
    const d = await this.open(); return new Promise((ok, bad) => { let out; const no = e => { if (/Quota/.test(e?.name)) this.state = 'full'; bad(e); }, t = d.transaction(stores, mode); t.oncomplete = () => ok(out); t.onabort = t.onerror = () => { no(t.error || new Error('storage')); }; (async () => f(n => t.objectStore(n)))().then(v => { out = v; }, e => { try { t.abort(); } catch { } no(e); }); });
  }
  /** Cards of everybody stored, oldest first; an empty list when storage is not available. */
  async cards() { try { const c = await this._tx(['cards'], 'readonly', s => wait(s('cards').getAll())); return c.sort((a, b) => a.made < b.made ? -1 : 1).map(x => ({ ...x, thumb: blob(x.thumb) })); } catch { return []; } }
  async body(id) { const b = await this._tx(['bodies'], 'readonly', s => wait(s('bodies').get(id))); if (!b) throw new Error('not on this device any more'); return { base: b.base, joints: b.joints, eyes: b.eyes, albedo: blob(b.albedo), relief: blob(b.relief) }; }
  static _card = async e => ({ id: e.id, name: e.name, blurb: e.blurb, made: e.made, stance: e.stance, quality: e.quality, origin: e.origin, params: structuredClone(e.params), notes: e.notes || [], thumb: await pack(e.thumb) });
  async put(e, d) { const c = await Shelf._card(e), b = { id: e.id, base: d.base, joints: d.joints, eyes: d.eyes, albedo: await pack(d.albedo), relief: await pack(d.relief) }; await this._tx(['cards', 'bodies'], 'readwrite', s => { s('bodies').put(b); s('cards').put(c); }); this.state = 'ok'; }
  async card(e) { const c = await Shelf._card(e); await this._tx(['cards'], 'readwrite', s => { s('cards').put(c); }); }
  async drop(id) { await this._tx(['cards', 'bodies'], 'readwrite', s => { s('cards').delete(id); s('bodies').delete(id); }); }
}
