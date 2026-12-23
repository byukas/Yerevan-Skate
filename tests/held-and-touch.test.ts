import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { CameraRig } from '../src/player/CameraRig'
import { bindCameraPointer } from '../src/player/CameraPointer'
import { MouseDrive } from '../src/player/MouseDrive'
import { Physics } from '../src/player/Physics'
import { TouchDrive } from '../src/player/TouchDrive'
import { MissionManager } from '../src/missions/MissionManager'
import { gates, traffic } from '../src/world/Map'
import { initMap, resetTraffic } from '../src/world/Kentron'
initMap(JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8')))

class Surface extends EventTarget {
  captured = new Set<number>()
  style = { cursor: '', transform: '' }
  dataset: Record<string, string> = {}
  pointerLockElement = null
  lockCount = 0
  setPointerCapture(id: number) {
    this.captured.add(id)
  }
  hasPointerCapture(id: number) {
    return this.captured.has(id)
  }
  releasePointerCapture(id: number) {
    this.captured.delete(id)
    this.send('lostpointercapture', { pointerId: id })
  }
  requestPointerLock() {
    this.lockCount++
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 100, height: 100 }
  }
  send(type: string, opts: Record<string, unknown> = {}) {
    const e = Object.assign(new Event(type, { cancelable: true }), {
      pointerType: 'touch',
      pointerId: 7,
      button: 0,
      buttons: 1,
      clientX: 50,
      clientY: 50,
      ...opts,
    })
    this.dispatchEvent(e)
    return e.defaultPrevented
  }
}
const dt = 1 / 120
function helmet() {
  const cam = new PerspectiveCamera()
  return { rig: new CameraRig(cam), cam }
}
function held() {
  const { rig, cam } = helmet()
  const p = new Physics()
  p.respawn(94, -542, 0)
  const doc = new Surface()
  let active: Surface | undefined = doc
  const scene = () => active as unknown as HTMLCanvasElement | undefined
  const mouse = new MouseDrive(doc as unknown as Document, scene, (m) => {
    if (m === 'off') rig.releaseLook()
  })
  const stop = bindCameraPointer(doc as unknown as Document, rig, scene, () => !mouse.engaged, {
    begin: () => mouse.hold(rig.viewYaw, rig.viewTilt),
    move: (x, y) => mouse.drag(x, y),
    end: () => mouse.release(),
  })
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) {
      p.tick(dt, mouse.tick(p, dt))
      rig.update(dt, p, i * dt, false, mouse.aim)
    }
  }
  tick(1)
  const fire = (type: string, opt: Record<string, unknown> = {}) =>
    doc.send(type, { pointerType: 'mouse', button: 0, buttons: 1, ...opt })
  return {
    p,
    rig,
    cam,
    doc,
    mouse,
    stop,
    tick,
    fire,
    ui: (target?: Surface) => {
      active = target
    },
  }
}

test('Desktop only guides while left button is held, immediately releases cursor and never requests Pointer Lock', () => {
  const { p, mouse, fire, doc, tick, cam } = held()
  const { x, z } = p
  fire('pointermove', { clientX: 380 })
  assert.equal(mouse.aim, undefined)
  assert.equal(fire('pointerdown'), true)
  assert.equal(doc.style.cursor, 'grabbing')
  assert.ok(doc.captured.has(7))
  fire('pointermove', { clientX: 50 + Math.PI / 2 / 0.0045 })
  tick(100)
  assert.ok(cam.getWorldDirection(new Vector3()).x > 0.95)
  assert.equal(p.a, 0)
  assert.equal(p.speed, 0)
  p.keys.push = true
  tick(118)
  assert.ok(Math.abs(p.a - Math.PI / 2) < 0.002)
  assert.ok(p.x > x + 2 && Math.abs(p.z - z) < 0.5)
  assert.equal(doc.lockCount, 0)
  assert.equal(fire('contextmenu', { button: 2 }), true)
  fire('pointerup', { buttons: 0 })
  assert.equal(doc.style.cursor, '')
  assert.equal(doc.captured.size, 0)
  assert.equal(mouse.aim, undefined)
  fire('pointermove', { clientX: 825 })
  const heading = p.a
  tick(49)
  assert.ok(Math.abs(p.a - heading) < 0.01, 'normal steering eases out without continuing the mouse turn')
})

test('LMB never starts over HUD/map, releases even if RMB remains down, and clears on mode/visibility loss', () => {
  const a = held()
  const b = new Surface()
  for (const scene of [b, undefined]) {
    a.ui(scene)
    assert.equal(a.fire('pointerdown'), false)
    assert.equal(a.fire('contextmenu'), false)
  }
  a.ui(a.doc)
  for (const cleanup of ['mouseup', 'pointercancel', 'lostpointercapture', 'mode-change']) {
    assert.equal(a.fire('pointerdown'), true)
    a.fire('pointermove', { buttons: 3, clientX: 72 })
    assert.ok(a.mouse.aim)
    if (cleanup === 'mode-change') a.stop()
    else a.fire(cleanup, { buttons: 2 })
    assert.equal(a.mouse.aim, undefined)
    assert.equal(a.doc.captured.size, 0)
    assert.equal(a.doc.style.cursor, '')
  }
  a.fire('pointerdown', { button: 2, buttons: 2 })
  a.fire('pointermove', { buttons: 2, clientX: 400 })
  a.tick(50)
  assert.ok(a.cam.getWorldDirection(new Vector3()).x > 0.7)
  assert.equal(a.mouse.aim, undefined)
  a.fire('pointerup', { button: 2, buttons: 0 })
})

function thumb(job = -1) {
  resetTraffic()
  const p = new Physics()
  const m = new MissionManager(p)
  m.start(job)
  if (job === -1) p.respawn(94, -542, 0)
  let active = true,
    t = 0,
    releases = 0
  const { rig, cam } = helmet()
  const pad = new Surface(),
    knob = new Surface()
  const touch = new TouchDrive(
    pad as unknown as HTMLElement,
    knob as unknown as HTMLElement,
    () => active,
    () => ({ yaw: rig.viewYaw, tilt: rig.viewTilt }),
    () => {},
    () => {
      releases++
      rig.releaseLook()
    },
  )
  const key = (name: Parameters<TouchDrive['button']>[1]) => {
    const button = new Surface()
    button.dataset.pad = name
    touch.button(button as unknown as HTMLButtonElement, name)
    return button
  }
  const boost = key('boost'),
    brake = key('brake'),
    ollie = key('ollie'),
    flip = key('flip'),
    shove = key('shove')
  rig.update(dt, p, 0, false)
  const tick = (n: number, trafficOn = false, until?: () => boolean) => {
    for (let i = 0; i < n && !m.result && !until?.(); i++) {
      if (trafficOn) traffic(t, p.x, p.z)
      p.tick(dt, touch.heading, touch.sample())
      touch.consume()
      m.tick(dt)
      if (i % 2 === 0) rig.update(dt * 2, p, t, false, touch.aim)
      t += dt
    }
  }
  const pop = (n: number) => {
    ollie.send('pointerdown', { pointerId: 17 })
    tick(n, true)
    ollie.send('pointerup', { pointerId: 17 })
    tick(2, true)
  }
  return {
    p,
    m,
    pad,
    knob,
    touch,
    cam,
    rig,
    boost,
    brake,
    ollie,
    flip,
    shove,
    tick,
    pop,
    pause: () => {
      active = false
      touch.cancel()
    },
    releases: () => releases,
  }
}

test('Left-stick dead zone and analog throttle; independent pointers steer while boosting and popping', () => {
  const a = thumb()
  assert.ok(a.pad.send('pointerdown', { clientX: 53 }))
  assert.equal(a.touch.heading, undefined)
  a.tick(70)
  assert.equal(a.p.speed, 0)
  assert.equal(a.p.a, 0)
  a.pad.send('pointermove', { clientX: 68, clientY: 50 })
  a.tick(120)
  assert.ok(a.p.a > 1.5 && a.p.speed > 0.8 && a.p.speed < 5)
  const speed = a.p.speed,
    x = a.p.x
  a.boost.send('pointerdown', { pointerId: 8 })
  a.ollie.send('pointerdown', { pointerId: 9 })
  assert.deepEqual(
    [a.pad.captured.has(7), a.boost.captured.has(8), a.ollie.captured.has(9)],
    [true, true, true],
  )
  assert.ok(a.knob.style.transform.includes('18'))
  a.tick(22)
  assert.ok(a.p.speed > speed && a.p.x > x && a.p.charge > 0.25)
  a.ollie.send('pointerup', { pointerId: 9 })
  a.tick(4)
  assert.ok(a.p.inAir && a.p.vy > 4)
  assert.equal(a.boost.dataset.held, '1')
  assert.ok(a.touch.sample()?.boost)
  a.flip.send('pointerdown', { pointerId: 10 })
  a.flip.send('pointerup', { pointerId: 10 })
  a.tick(3)
  assert.equal(a.p.flip, 1)
  a.boost.send('pointerup', { pointerId: 8 })
  a.pad.send('pointerup')
  assert.equal(a.touch.heading, undefined)
  assert.equal(a.touch.sample(), undefined)
  assert.equal(a.knob.style.transform, '')
})

test('Touch cancel with held stick/boost and a charged ollie leaves no stuck input, jump, or stale charge', () => {
  const a = thumb()
  a.pad.send('pointerdown', { clientY: 28 })
  a.boost.send('pointerdown', { pointerId: 8 })
  a.ollie.send('pointerdown', { pointerId: 9 })
  a.tick(36)
  assert.ok(a.p.charge > 0.45)
  a.ollie.send('pointercancel', { pointerId: 9 })
  a.tick(5)
  assert.ok(a.p.ground && a.p.charge === 0 && !a.touch.sample()!.pop)
  a.ollie.send('pointerdown', { pointerId: 11 })
  a.tick(17)
  a.pause()
  a.tick(10)
  assert.equal(a.p.charge, 0)
  assert.ok(a.p.ground)
  assert.equal(a.touch.sample(), undefined)
  assert.ok(a.releases() > 0)
  assert.equal(a.pad.captured.size + a.ollie.captured.size + a.boost.captured.size, 0)
  assert.equal(a.boost.send('pointerdown', { pointerId: 8 }), false)
  assert.equal(a.pad.send('pointerdown', { clientY: 35 }), false)
})

test('Sustained brake overrides boost; touch-looking holds the view independently of stick and ends once both lift', () => {
  const a = thumb()
  a.pad.send('pointerdown', { clientY: 11 })
  a.boost.send('pointerdown', { pointerId: 8 })
  a.tick(44)
  assert.ok(a.p.speed > 2.9)
  a.brake.send('pointerdown', { pointerId: 9 })
  a.tick(62)
  assert.equal(a.p.speed, 0)
  assert.ok(a.touch.look())
  const aim = a.touch.aim!.yaw
  a.touch.move(75, 90)
  a.tick(60)
  assert.ok(a.touch.aim!.yaw > aim + 0.4 && a.cam.getWorldDirection(new Vector3()).y < -0.47)
  a.pad.send('pointerup')
  assert.ok(a.touch.aim)
  a.touch.endLook()
  assert.equal(a.touch.aim, undefined)
})

const up = (a: ReturnType<typeof thumb>) => a.pad.send('pointerdown', { clientY: 8 })
const trick = (a: ReturnType<typeof thumb>, name: 'flip' | 'shove') => {
  a[name].send('pointerdown', { pointerId: 21 })
  a[name].send('pointerup', { pointerId: 21 })
}
test('All five missions remain completable using touch inputs and the real map physics', () => {
  const coffee = thumb(0)
  coffee.m.action()
  // Align the camera as it does on the real pickup.
  coffee.rig.snap()
  coffee.tick(1, true)
  up(coffee)
  coffee.tick(3000, true)
  assert.equal(coffee.m.result, 1, 'coffee')

  const line = thumb(1)
  up(line)
  line.tick(113, true)
  line.pop(10)
  line.tick(146, true, () => !!line.p.rail)
  assert.equal(line.p.rail?.id, 'subway')
  line.tick(38, true)
  line.pop(5)
  trick(line, 'flip')
  line.tick(170, true)
  assert.equal(line.m.result, 1, 'rails')

  const race = thumb(2)
  up(race)
  const base = race.touch.aim!.yaw
  for (let i = 0; i < 460 && !race.m.result; i++) {
    const g = gates[race.m.stage]
    const a = Math.atan2(g.x - race.p.x, Math.max(2, race.p.z - g.z)) - base
    race.pad.send('pointermove', { clientX: 50 + 42 * Math.sin(a), clientY: 50 - 42 * Math.cos(a) })
    race.tick(10, true)
  }
  assert.equal(race.m.result, 1, 'eight gates')
  assert.equal(race.m.stage, 8)

  const combo = thumb(3)
  for (const f of ['flip', 'shove', 'flip'] as const) {
    combo.pop(12)
    trick(combo, f)
    combo.tick(128, true)
  }
  assert.equal(combo.m.result, 1, 'combo')

  const posters = thumb(4)
  up(posters)
  for (let i = 0; i < 4; i++) {
    const z = posters.m.to!.z
    posters.tick(2160, true, () => posters.p.z < z + (i === 0 ? 4.25 : 6.85))
    posters.pop(11)
    posters.tick(168, true, () => posters.m.stage > i)
  }
  assert.equal(posters.m.result, 1, 'four posters')
})

test('Motor pedals support two fingers, independent steering/look, reverse and complete cancellation on pause or exit', async () => {
  const { CarDrive } = await import('../src/player/CarDrive')
  const a = thumb()
  const gas = new Surface(),
    rev = new Surface()
  gas.dataset.pad = 'gas'
  rev.dataset.pad = 'reverse'
  a.touch.button(gas as unknown as HTMLButtonElement, 'gas')
  a.touch.button(rev as unknown as HTMLButtonElement, 'reverse')
  const c = { x: 0, z: 0, angle: 0, w: 1.86, d: 4.25, paint: 1, mph: 0, live: true, braking: false }
  const drive = new CarDrive()
  drive.enter(c)
  function step(n: number) {
    for (let i = 0; i < n; i++) {
      const pad = a.touch.sample()
      drive.tick(
        dt,
        {
          throttle: Number(a.touch.gas) - Number(a.touch.reverse),
          steer: pad?.balance ?? 0,
          brake: !!pad?.brake || (a.touch.gas && a.touch.reverse),
          boost: false,
        },
        [c],
        () => true,
      )
      a.touch.consume()
    }
  }
  assert.equal(gas.send('pointerdown', { pointerId: 41 }), true)
  assert.equal(a.pad.send('pointerdown', { pointerId: 42, clientX: 95, clientY: 50 }), true)
  assert.equal(a.touch.lookAim, undefined, 'steering is not an independent camera drag')
  step(120)
  assert.ok(drive.speed > 5 && c.angle < -0.4)
  assert.equal(a.touch.look(), true)
  a.touch.move(36, 0)
  assert.ok(a.touch.lookAim)
  assert.equal(rev.send('pointerdown', { pointerId: 43 }), true)
  step(100)
  assert.equal(drive.speed, 0, 'both pedals brake rather than fighting')
  gas.send('pointerup', { pointerId: 41 })
  step(130)
  assert.ok(drive.speed < -5 && a.touch.reverse)
  rev.send('pointercancel', { pointerId: 43 })
  assert.equal(a.touch.reverse, false)
  gas.send('pointerdown', { pointerId: 44 })
  a.pause()
  assert.equal(a.touch.sample(), undefined)
  assert.equal(a.touch.lookAim, undefined)
  assert.equal(a.touch.gas || a.touch.reverse, false)
  assert.equal(gas.captured.size + rev.captured.size + a.pad.captured.size, 0)
})
