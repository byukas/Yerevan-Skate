import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { CameraRig } from '../src/player/CameraRig'
import { MouseDrive } from '../src/player/MouseDrive'
import { Physics } from '../src/player/Physics'
import { MissionManager } from '../src/missions/MissionManager'
import { gates, traffic } from '../src/world/Map'
import { initMap, resetTraffic, surfaceY } from '../src/world/Kentron'
initMap(JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8')))
const dt = 1 / 120
function setup(job = -1) {
  resetTraffic()
  const p = new Physics()
  const m = new MissionManager(p)
  m.start(job)
  if (job === -1) p.respawn(94, -542, 0)
  const camera = new PerspectiveCamera()
  const rig = new CameraRig(camera)
  let requests = 0
  const doc = Object.assign(new EventTarget(), {
    pointerLockElement: null as null | EventTarget,
    exitPointerLock() {
      doc.pointerLockElement = null
      doc.dispatchEvent(new Event('pointerlockchange'))
    },
    requestPointerLock() {
      requests++
    },
  })
  const states: string[] = []
  let scene: EventTarget | undefined = doc
  const drive = new MouseDrive(
    doc as unknown as Document,
    () => scene as unknown as HTMLCanvasElement | undefined,
    (s) => {
      states.push(s)
      if (s === 'off') rig.releaseLook()
    },
  )
  function grant() {
    doc.pointerLockElement = doc
    doc.dispatchEvent(new Event('pointerlockchange'))
  }
  function mouse(x: number, y = 0) {
    doc.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: x, movementY: y }))
  }
  function swipe(x: number, y = 0) {
    const n = Math.ceil(Math.max(Math.abs(x), Math.abs(y)) / 114)
    for (let i = 0; i < n; i++) mouse(x / n, y / n)
  }
  function begin() {
    drive.request(p.a)
    grant()
    rig.update(1 / 60, p, 0, false, drive.aim)
  }
  let t = 0
  function run(n: number, trafficOn = false, until?: () => boolean) {
    for (let i = 0; i < n && !m.result && !until?.(); i++) {
      t += dt
      if (trafficOn) traffic(t, p.x, p.z)
      p.tick(dt, drive.tick(p, dt))
      m.tick(dt)
      if (i % 2 === 0) rig.update(dt * 2, p, t, false, drive.aim)
    }
  }
  function pop(n = 5) {
    p.keys.pressed = p.keys.jump = true
    run(n, true)
    p.keys.jump = false
    p.keys.pop = true
    run(2, true)
  }
  return {
    p,
    m,
    doc,
    rig,
    camera,
    states,
    drive,
    mouse,
    swipe,
    grant,
    begin,
    run,
    pop,
    requests: () => requests,
    hide: () => {
      scene = undefined
    },
  }
}

test('Pointer Lock is explicit, releases on Esc, can re-enter, rejects a late grant after B/C/pause', () => {
  const a = setup()
  a.mouse(240)
  assert.equal(a.drive.aim, undefined)
  assert.equal(a.requests(), 0)
  a.begin()
  assert.equal(a.requests(), 1)
  assert.equal(a.drive.aim?.yaw, 0)
  a.mouse(100)
  assert.ok(a.drive.aim!.yaw > 0.44)
  a.doc.exitPointerLock()
  assert.equal(a.drive.engaged, false)
  a.drive.request(0)
  assert.equal(a.requests(), 2)
  a.hide()
  a.drive.stop()
  a.grant()
  assert.equal(a.doc.pointerLockElement, null)
  assert.equal(a.drive.engaged, false)
  assert.deepEqual(a.states, ['pending', 'locked', 'off', 'pending', 'off'])
})
test('A denied lock works only over the visible scene; a missing / replaced canvas cancels it', () => {
  const a = setup()
  a.drive.request(0)
  a.doc.dispatchEvent(new Event('pointerlockerror'))
  assert.equal(a.states.at(-1), 'window')
  a.mouse(110)
  const angle = a.drive.aim!.yaw
  assert.ok(angle > 0)
  a.hide()
  a.mouse(-200)
  assert.equal(a.drive.aim!.yaw, angle)
  a.run(1)
  assert.equal(a.drive.engaged, false)
  a.drive.request(0)
  assert.equal(a.requests(), 1)
})
test('No button held: yaw and bounded pitch affect the view only at rest, W carves then drives in that direction', () => {
  const { p, swipe: mouse, begin, run, drive, camera } = setup()
  const startX = p.x,
    startZ = p.z
  begin()
  mouse(Math.PI / 2 / 0.0045, 80)
  run(120)
  const right = () => camera.getWorldDirection(new Vector3())
  assert.equal(p.x, startX)
  assert.equal(p.z, startZ)
  assert.equal(p.a, 0)
  assert.equal(p.speed, 0)
  assert.ok(right().x > 0.8 && right().y < -0.4)
  mouse(0, -20000)
  run(90)
  assert.ok(right().y > 0 && right().y <= 0.12)
  assert.ok(camera.position.y > surfaceY(camera.position.x, camera.position.z) + 0.3)
  mouse(0, 0.4 / 0.0034)
  p.keys.push = true
  run(2)
  assert.ok(p.a > 0 && p.a < 0.1)
  run(110)
  assert.ok(Math.abs(p.a - Math.PI / 2) < 0.002)
  assert.ok(p.x > startX + 1.8 && Math.abs(p.z - startZ) < 0.45)
  assert.ok(right().x > 0.95 && Math.abs(right().z) < 0.01)
  assert.ok(Math.abs(drive.aim!.yaw - Math.PI / 2) < 1e-9)
  p.keys.push = false
  mouse(-110)
  const last = p.a
  run(12)
  assert.ok(p.a < last, 'coasting follows the direction of view')
  p.keys.stop = true
  run(100)
  assert.equal(p.speed, 0)
})
test('A/D trim the heading, S brakes; turning 180° from rest never shoots out backwards, no endless spin', () => {
  const { p, begin, swipe: mouse, run, drive } = setup()
  begin()
  const z = p.z
  mouse(Math.PI / 0.0045)
  p.keys.push = true
  run(22)
  assert.equal(p.speed, 0)
  assert.equal(p.z, z)
  run(125)
  assert.ok(p.z > z + 1 && Math.cos(p.a) < -0.99)
  p.keys.push = false
  p.keys.stop = true
  run(110)
  p.keys.stop = false
  p.keys.left = true
  run(28)
  assert.ok(Math.sin(p.a) > 0.15)
  p.keys.left = false
  p.keys.right = true
  run(70)
  p.keys.right = false
  assert.ok(Math.sin(p.a) < -0.35)
  drive.stop()
  const last = p.a
  run(200)
  assert.ok(Math.abs(last - p.a) < 0.3)
  assert.equal(p.speed, 0)
})
test('Mouse + WASD delivers coffee after pickup, keeps timing and re-aligns with the new start', () => {
  const a = setup(0)
  a.begin()
  a.mouse(125)
  a.run(90, true)
  assert.equal(a.m.stage, 0)
  a.m.action()
  a.drive.align(a.p.a)
  a.p.keys.push = true
  a.run(3000, true)
  assert.equal(a.m.result, 1)
  assert.ok(a.m.clock > 0 && a.m.clock < 32)
})
test('Guided riding clears all eight ordered gates using actual mouse deltas while holding W', () => {
  const a = setup(2)
  a.begin()
  a.p.keys.push = true
  for (let i = 0; i < 460 && !a.m.result; i++) {
    const g = gates[a.m.stage]
    const dir = Math.atan2(g.x - a.p.x, Math.max(2, a.p.z - g.z))
    a.swipe((dir - a.drive.aim!.yaw) / 0.0045)
    a.run(10, true)
  }
  assert.equal(a.m.result, 1)
  assert.equal(a.m.stage, 8)
})
test('Mouse look never changes rail balance; A/D still balance, pop-out and kickflip still finish the line', () => {
  const a = setup(1)
  a.begin()
  a.p.keys.push = true
  a.run(113, true)
  a.pop(10)
  a.run(146, true, () => !!a.p.rail)
  assert.equal(a.p.rail?.id, 'subway')
  a.mouse(77)
  const target = a.drive.aim!.yaw
  a.p.keys.left = true
  a.run(16, true)
  assert.ok(a.p.balance < -0.1)
  assert.equal(a.drive.aim!.yaw, target)
  a.p.keys.left = false
  a.mouse(-77)
  a.run(22, true)
  a.pop(4)
  a.p.keys.trick = 1
  a.run(170, true)
  assert.equal(a.m.result, 1)
})
test('Combo and four poster landings use the same controls in mouse mode', () => {
  const combo = setup(3)
  combo.begin()
  for (const trick of [1, 2, 1]) {
    combo.pop(12)
    combo.p.keys.trick = trick
    combo.run(128, true)
  }
  assert.equal(combo.m.result, 1)
  const a = setup(4)
  a.begin()
  a.p.keys.push = true
  for (let i = 0; i < 4; i++) {
    const z = a.m.to!.z
    a.run(2160, true, () => a.p.z < z + (i === 0 ? 4.25 : 6.85))
    a.pop(11)
    a.run(168, true, () => a.m.stage > i)
  }
  assert.equal(a.m.result, 1)
})

test('Chrome toolbar-to-centre warp on the initial lock is not a direction command', () => {
  const a = setup()
  a.begin()
  a.mouse(-579, 331)
  a.mouse(0, 0)
  a.mouse(599, 252)
  assert.equal(a.drive.aim?.yaw, 0)
  assert.equal(a.drive.aim?.tilt, 0)
  a.mouse(26, 14)
  assert.ok(a.drive.aim!.yaw > 0.11 && a.drive.aim!.tilt > 0.04)
})
