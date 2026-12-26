// What phones do differently: the on-screen keyboard, and a picture the system takes away while the app is in the background. docs/BROWSERS.md says what was tested where.
import { typing } from './dom.js';

/** While a text field of the panel is in use on a phone, the page has the class "typing" (app.css and layout.js give the field the room), and the field stays in sight.
 *  Where the page itself does not shrink for the keyboard (iPhones up to iOS 26), only the visual viewport does, and Safari also moves it down to the field: the app follows both, or its upper part would be out of sight with an empty strip below. */
export function followKeyboard(root, body, changed) {
  const v = window.visualViewport, html = document.documentElement, small = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600; let last = '', off = 0, up = false; const most = {}; // the greatest height seen at this width: no keyboard
  const field = () => typing(document.activeElement) && body.contains(document.activeElement);
  const fit = () => { const w = innerWidth, now = v.height * v.scale; most[w] = Math.max(most[w] || 0, now); const open = most[w] - now > 120; if (small() && open !== up) { if (open && field()) html.classList.add('typing'); else if (!open && now > most[w] - 60 && most[w] > 300) html.classList.remove('typing'); up = open; } // Android's back button closes the keyboard and leaves the cursor in the field
    const on = innerHeight - v.height * v.scale > 120 && v.scale < 1.05, top = on ? Math.max(0, Math.round(v.offsetTop)) : 0, k = on + '|' + v.height + '|' + top; if (k === last) return; last = k; root.style.height = on ? v.height + 'px' : ''; root.style.top = top ? top + 'px' : ''; if (!on && scrollY) scrollTo(0, 0); changed(); setTimeout(show, 60); };
  const show = () => { const e = document.activeElement; if (!html.classList.contains('typing') || !body.contains(e)) return; const r = e.getBoundingClientRect(), b = body.getBoundingClientRect(), low = r.bottom + (e.tagName === 'TEXTAREA' ? 58 : 8) - b.bottom; if (low > 0) body.scrollTop += Math.min(low, r.top - b.top - 4); else if (r.top < b.top) body.scrollTop += r.top - b.top - 8; };
  const end = () => { if (field()) return; html.classList.remove('typing'); changed(); };
  if (v) { fit(); v.addEventListener('resize', fit); v.addEventListener('scroll', fit); }
  body.addEventListener('focusin', e => { if (!typing(e.target) || e.target.tagName === 'SELECT' || !small()) return; clearTimeout(off); html.classList.add('typing'); changed(); for (const t of [60, 450]) setTimeout(show, t); });
  body.addEventListener('focusout', () => { clearTimeout(off); off = setTimeout(end, 250); }); // not at once: the tap that ends the typing has to find its button where it was
  body.addEventListener('click', e => { if (html.classList.contains('typing') && e.target.closest('button')) document.activeElement.blur(); });
}

/** Phones take the graphics memory of a page that is out of sight, so the picture is gone when somebody comes back from another app. Loading again brings it back, and nobody has to press a button; `safe()` says whether nothing would be lost by it. Returns whether that is going to happen; at most once in two minutes, so that a phone with too little memory does not load for ever. */
export function comeBack(canvas, safe) {
  const KEY = 'visage.back', now = Date.now(); let last = 0; try { last = +sessionStorage.getItem(KEY) || 0; } catch { return false; } if (now - last < 120000 || !safe() || !(document.hidden || now - (comeBack.seen || 0) < 3000)) return false;
  const go = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', go); try { sessionStorage.setItem(KEY, Date.now()); } catch { return; } location.reload(); };
  document.addEventListener('visibilitychange', go); go(); return true;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) comeBack.seen = Date.now(); });
