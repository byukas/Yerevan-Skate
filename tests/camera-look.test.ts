import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { CameraRig } from '../src/player/CameraRig'
import { bindCameraPointer } from '../src/player/CameraPointer'
import { Physics } from '../src/player/Physics'
import { MissionManager } from '../src/missions/MissionManager'
import { traffic } from '../src/world/Map'
import { initMap, surfaceY, blocked, resetTraffic } from '../src/world/Kentron'
import { station } from '../src/world/South'
initMap(JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8')))

function fixture() {
  const p = new Physics()
  p.respawn(94, -542, 0)
  const camera = new PerspectiveCamera(64, 16 / 9, 0.106, 210)
  const rig = new CameraRig(camera)
  function frames(n = 60, dt = 1 / 60) {
    for (let i = 0; i < n; i++) rig.update(dt, p, i * dt, false)
  }
  frames(1)
  const behind = camera.position.clone()
  return { p, camera, rig, frames, behind }
}

test('Follow camera looks right/left, behind and vertically, wraps and eases home without rotating the board', () => {
  const { p, camera, rig, frames, behind } = fixture()
  const forward = () => camera.getWorldDirection(new Vector3())
  const dx = Math.PI / 2 / 0.0065
  rig.lookAround(dx, 0)
  frames()
  assert.ok(forward().x > 0.92 && camera.position.x < p.x - 2)
  rig.lookAround(dx, 0)
  frames()
  assert.ok(forward().z > 0.92)
  rig.lookAround(dx, 0)
  frames()
  assert.ok(forward().x < -0.92)
  rig.lookAround(dx, 0)
  frames()
  assert.ok(camera.position.distanceTo(behind) < 0.001)
  rig.lookAround(0, 10000)
  frames()
  assert.ok(forward().y < -0.65 && forward().y > -0.88)
  rig.lookAround(0, -20000)
  frames()
  assert.ok(forward().y > 0 && forward().y < 0.15)
  assert.ok(camera.position.y > surfaceY(camera.position.x, camera.position.z) + 0.3)
  rig.lookAround(-dx, 0)
  frames()
  rig.releaseLook()
  const turned = camera.position.clone()
  frames(1)
  assert.ok(camera.position.distanceTo(turned) < 0.05)
  frames(120)
  assert.ok(camera.position.distanceTo(behind) < 0.001)
  assert.equal(p.a, 0)
  assert.equal(p.speed, 0)
  assert.equal(rig.orbit, false)
})

test('W held with a rotating view has identical position, heading, speed, clock and delivery result at every 120 Hz tick', () => {
  function run(inspect: boolean) {
    resetTraffic()
    const { p, rig } = fixture()
    const m = new MissionManager(p)
    m.start(0)
    m.action()
    p.keys.push = true
    const samples: number[] = []
    for (let n = 0; n < 3000 && !m.result; n++) {
      traffic(n / 120, p.x, p.z)
      p.tick(1 / 120)
      m.tick(1 / 120)
      if (n % 2 === 0) {
        if (inspect && n < 1250) rig.lookAround(4, Math.sin(n / 52))
        if (inspect && n === 1250) rig.releaseLook()
        rig.update(1 / 60, p, n / 120, false)
      }
      samples.push(p.x, p.z, p.a, p.speed, m.clock)
      assert.equal(p.keys.push, true)
      assert.equal(rig.orbit, false)
    }
    assert.equal(m.result, 1)
    assert.ok(m.clock < 30 && m.clock > 0)
    return samples
  }
  assert.deepEqual(run(true), run(false))
})

test('A fast pan towards the real station wall stays on the open side and above the ground', () => {
  const { p, rig, camera, frames } = fixture()
  p.respawn(station.x + 1.45, station.z, 0)
  assert.equal(blocked(p.x, p.z, 0.33), false)
  assert.equal(blocked(p.x - 2, p.z), true)
  rig.snap()
  frames(1)
  rig.lookAround(Math.PI / 2 / 0.0065, -410)
  for (let i = 0; i < 45; i++) {
    frames(1, i % 3 === 0 ? 0.081 : 1 / 60)
    const v = camera.position
    assert.equal(blocked(v.x, v.z, 0.1), false)
    assert.ok(v.y > surfaceY(v.x, v.z) + 0.3)
  }
  assert.ok(camera.position.x < p.x - 0.35 && camera.position.x > station.x)
})

function controls() {
  const { rig, p, camera, frames, behind } = fixture()
  let id = -1
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: '' },
    hasPointerCapture(n: number) {
      return n === id
    },
    setPointerCapture(n: number) {
      id = n
    },
    releasePointerCapture(n: number) {
      assert.equal(id, n)
      id = -1
    },
  })
  let active: unknown = canvas
  const cancel = bindCameraPointer(
    canvas as unknown as Document,
    rig,
    () => active as HTMLCanvasElement | undefined,
  )
  const send = (type: string, props: Record<string, unknown> = {}) => {
    const e = Object.assign(
      new Event(type, { cancelable: true }),
      { pointerId: 4, pointerType: 'mouse', button: 2, buttons: 2, clientX: 0, clientY: 0 },
      props,
    )
    canvas.dispatchEvent(e)
    return e.defaultPrevented
  }
  return {
    p,
    rig,
    camera,
    frames,
    behind,
    cancel,
    send,
    captured: () => id,
    setTarget: (target: unknown) => (active = target),
  }
}
test('RMB only captures the active game field, ignores UI/map, touch, unrelated pointer and cancels safely', () => {
  const c = controls()
  assert.ok(c.send('pointerdown'))
  assert.equal(c.captured(), 4)
  assert.ok(c.send('contextmenu'))
  c.send('pointermove', { clientX: 235 })
  c.send('pointerup', { pointerId: 9 })
  assert.equal(c.captured(), 4)
  c.frames()
  assert.ok(c.camera.position.x < c.p.x - 2)
  c.send('pointerup')
  assert.equal(c.captured(), -1)
  c.frames(120)
  assert.ok(c.camera.position.distanceTo(c.behind) < 0.001)
  for (const pointerType of ['touch', 'pen']) {
    assert.equal(c.send('pointerdown', { pointerType }), false)
    assert.equal(c.send('contextmenu', { pointerType }), false)
  }
  assert.equal(c.send('pointerdown', { button: 1 }), false)
  for (const target of [undefined, {}, new EventTarget()]) {
    c.setTarget(target)
    assert.equal(c.send('pointerdown'), false)
    assert.equal(c.send('contextmenu'), false)
    assert.equal(c.captured(), -1)
  }
})

test('LMB drag, pointer cancellation, state reset and independent C diorama agree on capture ownership', () => {
  const c = controls()
  for (const cause of ['lostpointercapture', 'pointercancel', 'reset']) {
    assert.ok(c.send('pointerdown', { button: 0, buttons: 1 }))
    c.send('pointermove', { clientX: -240, buttons: 1 })
    c.frames()
    assert.ok(c.camera.position.x > c.p.x + 2)
    if (cause === 'reset') c.cancel()
    else c.send(cause)
    assert.equal(c.captured(), -1)
    c.frames()
    assert.ok(c.camera.position.distanceTo(c.behind) < 0.001)
  }
  c.rig.toggle()
  const base = c.rig.az
  assert.ok(c.send('pointerdown', { pointerType: 'touch', button: 0, buttons: 1 }))
  c.send('pointermove', { pointerType: 'touch', clientX: 50, clientY: 90 })
  c.send('pointerup', { pointerType: 'touch' })
  assert.equal(c.rig.az, base - 0.3)
  c.rig.zoom(100)
  assert.ok(c.rig.radius > 37)
  c.rig.toggle()
  c.frames(1)
  assert.equal(c.rig.orbit, false)
  assert.ok(c.camera.position.distanceTo(c.behind) < 0.001)
})
