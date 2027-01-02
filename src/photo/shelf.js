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
    const d = await this.open(); return new Promise((ok, bad) => { let out; const no = e => { if (/Quota/.test(e?.name)) this.state = 'full'; bad(e); }, t = d.transaction(stores, mode); t.oncomplete = () => ok(out); t.onabort = t.onerror = x => { no(t.error || x.target?.error || new Error('storage')); }; (async () => f(n => t.objectStore(n)))().then(v => { out = v; }, e => { try { t.abort(); } catch { } no(e); }); });
  }
  /** Cards of everybody stored, oldest first; an empty list when storage is not available (`unread` then says so). */
  async cards() {
    try {
      const [all, ids] = await this._tx(['cards', 'bodies'], 'readonly', s => Promise.all([wait(s('cards').getAll()), wait(s('bodies').getAllKeys())])), has = new Set(ids), c = all.filter(x => has.has(x.id)); if (c.length < all.length) this._sweep(all.filter(x => !has.has(x.id)).map(x => x.id)).catch(() => {});
      return c.sort((a, b) => a.made < b.made ? -1 : 1).map(x => ({ ...x, thumb: blob(x.thumb) }));
    } catch { this.unread = true; return []; }
  }
  /** Earlier versions could leave the card of somebody deleted behind: a name, a face and settings that nobody could open or delete. Looks again before it deletes, because another tab may just be storing them. */
  _sweep(ids) { return this._tx(['cards', 'bodies'], 'readwrite', s => Promise.all(ids.map(async id => { if (await wait(s('bodies').getKey(id)) === undefined) s('cards').delete(id); }))); }
  async body(id) { const b = await this._tx(['bodies'], 'readonly', s => wait(s('bodies').get(id))); if (!b) throw new Error('not on this device any more'); return { base: b.base, joints: b.joints, eyes: b.eyes, albedo: blob(b.albedo), relief: blob(b.relief) }; }
  async has(id) { return await this._tx(['bodies'], 'readonly', s => wait(s('bodies').getKey(id))) !== undefined; }
  static _card = async e => ({ id: e.id, name: e.name, blurb: e.blurb, made: e.made, stance: e.stance, quality: e.quality, far: e.far, pitch: e.pitch, params: structuredClone(e.params), first: structuredClone(e.first), notes: e.notes || [], ...(e.beside && { beside: e.beside }), likeness: e.likeness || null, thumb: await pack(e.thumb) });
  /** Card and body together. fresh() is asked at the last moment whether somebody new is still wanted; without it only somebody who is there already is written again. A person deleted meanwhile, here or in another tab, therefore stays deleted. */
  async put(e, d, fresh) {
    const c = await Shelf._card(e), b = { id: e.id, base: d.base, joints: d.joints, eyes: d.eyes, albedo: await pack(d.albedo), relief: await pack(d.relief) };
    await this._tx(['cards', 'bodies'], 'readwrite', async s => { if (fresh ? !fresh() : await wait(s('bodies').getKey(e.id)) === undefined) return; s('bodies').put(b); s('cards').put(c); }); this.state = 'ok'; if (fresh && !this.asked) { this.asked = true; Promise.resolve(globalThis.navigator?.storage?.persist?.()).catch(() => {}); } // asks the browser not to clear this when the disk runs low
  }
  /** The card alone: name, settings, small picture. Only for somebody who is still there, see put(). */
  async card(e) { const c = await Shelf._card(e); await this._tx(['cards', 'bodies'], 'readwrite', async s => { if (await wait(s('bodies').getKey(e.id)) !== undefined) s('cards').put(c); }); }
  async drop(id) { await this._tx(['cards', 'bodies'], 'readwrite', s => { s('cards').delete(id); s('bodies').delete(id); }); this.radio?.postMessage({ dropped: id }); }
  /** f(id) runs when another tab has deleted somebody. */
  listen(f) { try { this.radio = new BroadcastChannel(NAME); this.radio.onmessage = e => { if (e.data?.dropped) f(e.data.dropped); }; } catch { /* an older browser: the tabs do not know of each other, and put() and card() still write nobody who is gone */ } }
}
