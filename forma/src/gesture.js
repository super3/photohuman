// Keep the playback renderer responsive while editing a single frame.
// Input events only change the requested quality. Resize in the next
// scheduled draw to avoid clearing the canvas between pointer events.
export function interactionPreview(canvas, settle) {
  const held = new Set()
  let scrolling
  function finish() {
    if (!held.size && !scrolling) settle()
  }
  function release({ pointerId }) {
    if (held.delete(pointerId)) finish()
  }
  function reset() {
    held.clear()
    clearTimeout(scrolling)
    scrolling = undefined
    settle()
  }
  document.addEventListener(
    'pointerdown',
    (event) => {
      const t = event.target
      if (t === canvas || t.closest('#seek, #aimPad, #panel input[type=range]'))
        held.add(event.pointerId)
    },
    true,
  )
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    document.addEventListener(type, release, true)
  }
  canvas.addEventListener(
    'wheel',
    () => {
      clearTimeout(scrolling)
      scrolling = setTimeout(() => {
        scrolling = undefined
        finish()
      }, 260)
    },
    { passive: true },
  )
  window.addEventListener('blur', reset)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reset()
  })
  return () => held.size > 0 || !!scrolling
}
