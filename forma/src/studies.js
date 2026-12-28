import { lookDefaults } from './look.js'
// Each setup changes the camera, lights, performance and wardrobe.
// Leave the uploaded identity, shape, pigment, hair and eye color intact.
export function studySetup(layers) {
  return {
    settings: {
      room: layers ? 'Window' : 'Desk',
      light: 'Studio',
      loft: true,
      environmentYaw: -66,
      blur: 31,
      exposure: 100,
      azimuth: layers ? -66 : -62,
      elevation: 23,
      key: layers ? 143 : 91,
      fill: layers ? 39 : 33,
      rim: layers ? 111 : 147,
      expression: 'Neutral',
      intensity: layers ? 56 : 22,
      blink: true,
      contact: true,
      ...lookDefaults,
      source: 0,
      motion: layers ? 'Still' : 'Portrait study',
      shoulderWidth: layers ? 98 : 100,
      shirt: layers ? '#697860' : '#f4f2ec',
      jaw: 0,
      brows: 0,
      squint: 0,
      pan: 0,
      tilt: 0,
      roll: 0,
      speed: 1,
      mode: 0,
      channels: {},
    },
    view: { distance: 0, yaw: 0, pitch: 1.4, zoom: layers ? 1.038 : 0.991, dx: 0, dy: -6 },
  }
}

export function takeSetup() {
  const setup = studySetup(false)
  Object.assign(setup.settings, {
    motion: 'Studio take',
    intensity: 0,
    shirt: '#ffffff',
    shoulderWidth: 106,
  })
  return setup
}
