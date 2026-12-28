// Simulate input lifetimes without a display. Exercise real WebGL output in gesture.py.
import assert from 'node:assert/strict'
import { interactionPreview } from '../src/gesture.js'

const original = ['document', 'window', 'setTimeout', 'clearTimeout'].map((k) => [k, globalThis[k]])
try {
  const tasks = new Map()
  let index = 0
  globalThis.setTimeout = (fn) => {
    tasks.set(++index, fn)
    return index
  }
  globalThis.clearTimeout = (id) => tasks.delete(id)
  function surface() {
    const events = {}
    return {
      addEventListener(name, cb) {
        events[name] = cb
      },
      fire(name, pointerId, target) {
        events[name]({ pointerId, target })
      },
    }
  }
  globalThis.document = surface()
  globalThis.window = surface()
  const canvas = surface()
  let releases = 0
  const live = interactionPreview(canvas, () => releases++)
  const grip = (id, target = canvas) => document.fire('pointerdown', id, target)
  const release = (id) => document.fire('pointerup', id)
  const tick = () => {
    for (const [k, cb] of tasks) {
      tasks.delete(k)
      cb()
    }
  }
  assert.equal(live(), false)
  grip(1, { closest: () => null })
  release(1)
  assert.equal(live(), false)
  assert.equal(releases, 0)
  grip(1)
  grip(2)
  release(2)
  assert.equal(live(), true)
  document.fire('pointercancel', 1)
  document.fire('lostpointercapture', 1)
  assert.equal(live(), false)
  assert.equal(releases, 1)
  for (const name of ['#seek', '#aimPad', '#panel input[type=range]']) {
    grip(5, { closest: (sel) => sel.includes(name) })
    assert.equal(live(), true)
    document.fire('lostpointercapture', 5)
    assert.equal(live(), false)
  }
  grip(6)
  canvas.fire('wheel')
  canvas.fire('wheel')
  assert.equal(tasks.size, 1)
  release(6)
  assert.equal(live(), true)
  tick()
  assert.equal(live(), false)
  grip(7)
  canvas.fire('wheel')
  tick()
  assert.equal(live(), true)
  window.fire('blur')
  assert.equal(live(), false)
  grip(8)
  canvas.fire('wheel')
  document.hidden = true
  document.fire('visibilitychange')
  assert.equal(tasks.size, 0)
  assert.equal(live(), false)
  console.log('Orbit, pinch, slider, wheel, pointer loss and tab switch passed')
} finally {
  for (const [k, v] of original)
    if (v === undefined) delete globalThis[k]
    else globalThis[k] = v
}
