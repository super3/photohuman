// The page behind embed.html: one person in a frame of somebody else's page. Options come in the address, calls and answers as messages. Described in docs/API.md.
// Only the pages named with `origin` in the address may call, and only they get answers. People whom a visitor made from photos are never shown or listed here.
import { create, PhotohumanError } from './photohuman.js';
const Q = new URLSearchParams(location.search), $ = i => document.getElementById(i), site = o => { try { const u = new URL(o); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; } };
const friends = new Set(Q.getAll('origin').map(site).filter(Boolean)), outside = window.parent !== window, CALLS = new Set(['choose', 'set', 'get', 'settings', 'options', 'say', 'stop', 'feel', 'look', 'move', 'camera', 'picture', 'people', 'voices', 'feelings', 'moves', 'current', 'missing']);
/** To whom messages go: the page around this frame, if it was named. Most browsers say which page that is; where none does, every page that was named is tried, and the browser delivers only to the right one. */
const above = site(location.ancestorOrigins?.[0]), from = site(document.referrer); let ears = above ? [above].filter(o => friends.has(o)) : friends.has(from) ? [from] : [...friends];
const tell = m => { if (outside) for (const o of ears) window.parent.postMessage(m, o); }, event = (type, detail) => tell({ photohuman: 'event', type, detail }), plain = e => ({ code: e?.code || 'failed', message: e?.message || String(e) });

function options() {
  const o = { camera: {} }, n = k => { const v = Q.get(k); if (v !== null) { if (v.trim() === '' || !Number.isFinite(+v)) throw new PhotohumanError('bad-value', `“${k}” in the address needs a number.`); return +v; } };
  for (const k of ['person', 'feeling', 'label', 'settings']) if (Q.get(k)) o[k] = Q.get(k); if (Q.get('view')) o.camera.view = Q.get('view'); for (const k of ['yaw', 'pitch', 'span', 'lens']) if (Q.has(k)) o.camera[k] = n(k);
  const c = Q.get('controls'), q = Q.get('quality'); if (c !== null) o.controls = c === 'turn' ? 'turn' : !/^(0|false|no|off)$/i.test(c); if (q) o.quality = Number.isFinite(+q) ? +q : q; return o;
}
const made = (async () => create($('stage'), { ...options(), onProgress(f) { $('bar').style.transform = `scaleX(${f})`; event('progress', f); } }))();
made.then(p => {
  $('load').remove(); for (const t of ['person', 'speech', 'camera', 'error']) p.on(t, d => { event(t, d); if (t === 'error' && d.fatal) say(d); });
  event('ready', { current: p.current, people: p.people, voices: p.voices, feelings: p.feelings, moves: p.moves });
}, e => { console.error(e); say(e); event('error', { ...plain(e), fatal: true }); });
/** What visitors read. The page around the frame gets the technical sentence; a mistake in the address is for the developer and stays as it is. */
function say({ code, message }) {
  const l = $('load') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'load' })), again = { lost: 'The picture was lost.', network: 'This could not be loaded.', failed: 'Something went wrong here.' }[code], make = (tag, o) => Object.assign(document.createElement(tag), o);
  l.setAttribute('role', 'alert'); l.replaceChildren(make('p', { textContent: again || message }), ...(again ? [make('button', { type: 'button', textContent: 'Reload', onclick: () => location.reload() })] : []));
}

addEventListener('message', async e => {
  const m = e.data; if (e.source !== window.parent || !outside || !friends.has(e.origin) || m?.photohuman !== 'call') return; ears = [e.origin]; const answer = x => e.source.postMessage({ photohuman: 'answer', id: m.id, ...x }, e.origin);
  try { if (!CALLS.has(m.name)) throw new PhotohumanError('bad-value', `There is no call “${m.name}”.`); const p = await made, args = m.args ?? []; if (!Array.isArray(args)) throw new PhotohumanError('bad-value', '“args” is a list.'); answer({ value: await (typeof p[m.name] === 'function' ? p[m.name](...args) : p[m.name]) }); } catch (x) { answer({ error: plain(x) }); }
});
