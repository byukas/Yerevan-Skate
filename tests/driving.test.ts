import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  initMap,
  fleet,
  animateTraffic,
  setParkingFilter,
  motor,
  resetTraffic,
  type Vehicle,
} from '../src/world/Kentron'
import { CarDrive, closestParked, exitSpot, parkDistance } from '../src/player/CarDrive'
import { MotorMode } from '../src/player/MotorMode'
import { CameraRig } from '../src/player/CameraRig'
import { Physics } from '../src/player/Physics'
import { intersects, JunctionTraffic } from '../src/world/JunctionTraffic'

const car = (x = 0, z = 0, angle = 0): Vehicle => ({
  x,
  z,
  angle,
  live: true,
  w: 1.86,
  d: 4.25,
  mph: 0,
  braking: false,
  paint: 1,
})
const pose = (c: Vehicle) => ({ x: c.x, z: c.z, u: -Math.sin(c.angle), v: -Math.cos(c.angle) })
const dt = 1 / 120
const control = (throttle = 1, steer = 0, brake = false, boost = false) => ({ throttle, steer, brake, boost })
const free = () => true
const realMap = JSON.parse(readFileSync('public/kentron.json', 'utf8'))
function boot() {
  initMap(realMap)
  const sim = new MotorMode(),
    p = new Physics()
  setParkingFilter(sim.validBay)
  animateTraffic(0)
  return { p, sim }
}

test('Selection measures oriented door distance and excludes live traffic, parked cars moving, hidden and obstructed cars', () => {
  const ai = car(0, 0),
    far = car(50, 0),
    parked = car(1, 0, Math.PI / 2),
    moving = { ...parked, mph: 4 },
    hidden = { ...parked, live: false }
  assert.equal(closestParked([ai, far, hidden, moving, parked], 1, { x: 1, z: 2.6 }, free), parked)
  assert.equal(
    closestParked([ai, far, hidden, moving, parked], 1, { x: 1, z: 2.6 }, () => false),
    undefined,
  )
  assert.equal(closestParked([parked], 0, { x: 100, z: 80 }, free), undefined)
})
test('Heading agrees with actual mesh nose at a diagonal; right steering, braking, reverse steering and handbrake are distinct', () => {
  const c = car(0, 0, 1.03),
    d = new CarDrive()
  d.enter(c)
  for (let i = 0; i < 240; i++) d.tick(dt, control(), [c], free)
  assert.ok(Math.abs(c.x / c.z - Math.tan(1.03)) < 0.001)
  assert.ok(c.x < 0 && c.z < 0 && d.speed > 11)
  const before = c.angle
  for (let i = 0; i < 55; i++) d.tick(dt, control(1, 1), [c], free)
  assert.ok(c.angle < before)
  d.tick(dt, control(-1), [c], free)
  assert.ok(c.braking && d.speed > 0)
  for (let i = 0; i < 320; i++) d.tick(dt, control(-1), [c], free)
  assert.ok(d.speed < -5)
  const reversing = c.angle
  for (let i = 0; i < 45; i++) d.tick(dt, control(-1, 1), [c], free)
  assert.ok(c.angle > reversing)
  for (let i = 0; i < 160; i++) d.tick(dt, control(-1, 1, true), [c], free)
  const pos = [c.x, c.z, c.angle]
  for (let i = 0; i < 30; i++) d.tick(dt, control(0, 1, true), [c], free)
  assert.equal(d.speed, 0)
  assert.deepEqual([c.x, c.z, c.angle], pos)
})
test('Driving stops before traffic and buildings, and reverse can free a blocked vehicle', () => {
  const lead = car(0, -18, 0.34),
    me = car(),
    d = new CarDrive()
  d.enter(me)
  let impacts = 0
  for (let i = 0; i < 500; i++) {
    d.tick(dt, control(), [me, lead], free)
    assert.equal(intersects(pose(me), pose(lead)), false)
    impacts += Number(d.impact)
  }
  assert.ok(impacts >= 1 && me.z > -18 && me.z < -10)
  const stop = me.z
  for (let i = 0; i < 180; i++) d.tick(dt, control(-1), [me, lead], free)
  assert.ok(me.z > stop + 4)
  const wall = me.z - 5
  for (let i = 0; i < 800; i++) d.tick(dt, control(), [me], (_x, z, r) => z - r > wall)
  assert.ok(me.z >= wall + 2.14 && d.speed === 0)
})
test('Traffic honours the manually controlled moving footprint, including after the driver exits', () => {
  const traffic = car(),
    manual = car(0, 0, Math.PI)
  traffic.live = false
  const ai = new JunctionTraffic([traffic, manual], 1)
  const lane = {
    id: 1,
    path: [
      [0, 32],
      [0, -120],
    ] as [number, number][],
    run: [0, 152],
    length: 152,
    gap: 200,
    phase: 0,
    speed: 7,
  }
  ai.setManualCar(manual)
  ai.park()
  for (let i = 0; i < 900; i++) {
    if (i < 250) manual.z -= dt * 1.8
    ai.tick(i * dt, 1, 1, [lane])
    if (traffic.live) assert.equal(intersects(pose(traffic), pose(manual)), false)
  }
  assert.ok(traffic.live && ai.stats.progress > 13 && ai.stats.braked > 0)
})
test('Real starting street: approach and enter a genuine parked car, stream across local reselection, stop, exit safely and reenter it', () => {
  const { p, sim } = boot()
  assert.equal(sim.near(p), undefined)
  const selected = sim.starter(p)!
  assert.ok(selected && fleet.indexOf(selected) >= motor.capacity)
  for (const c of fleet.slice(motor.capacity)) if (c.live) assert.ok(sim.seatFor(c))
  const door = exitSpot(selected, (x, z) => sim.space.clear(x, z, 0.46))!
  p.respawn(door.x, door.z, -selected.angle)
  assert.equal(sim.near(p), selected)
  sim.enter(p, selected)
  const oldX = p.x,
    oldZ = p.z
  let tick = 0
  function advance(n: number, e = control()) {
    for (let j = 0; j < n; j++) {
      animateTraffic(++tick * dt, p.x, p.z)
      sim.tick(p, e, dt)
      for (const c of fleet) if (c.live && c !== selected) assert.ok(!intersects(pose(selected), pose(c)))
      assert.ok(selected.live && sim.active)
      assert.equal(p.a, -selected.angle)
    }
  }
  advance(300)
  assert.ok(Math.hypot(p.x - oldX, p.z - oldZ) > 18 && p.speed > 10)
  assert.equal(sim.exit(p), 'moving')
  advance(220, control(0, 0, true))
  const stopped = [selected.x, selected.z]
  assert.equal(sim.exit(p), 'ok')
  assert.ok(sim.space.clear(p.x, p.z, 0.46) && parkDistance(selected, p.x, p.z) > 0.5)
  assert.equal(sim.active, false)
  animateTraffic(++tick * dt, p.x + 45, p.z + 10)
  animateTraffic(++tick * dt, p.x, p.z)
  assert.deepEqual([selected.x, selected.z], stopped)
  assert.equal(sim.near(p), selected)
  sim.enter(p, selected)
  sim.reset()
  resetTraffic()
  assert.ok(!sim.active && !selected.live)
})
test('Exit never materialises the rider in blocked doors; switches to the passenger side if only that door is free', () => {
  const c = car(0, 0, Math.PI / 2)
  assert.equal(
    exitSpot(c, () => false),
    undefined,
  )
  const spot = exitSpot(c, (_x, z) => z < -1.8)!
  assert.ok(spot && spot.z < -1.8 && parkDistance(c, spot.x, spot.z) > 0.5)
})
test('Distinct low car chase camera sees forward and leaves both bumpers in front of the eye', () => {
  boot()
  const p = new Physics()
  p.respawn(94, -513, 0)
  p.speed = 9
  const run = (carMode: boolean) => {
    const cam = new PerspectiveCamera(61, 16 / 9, 0.1, 200)
    new CameraRig(cam).update(1 / 60, p, 0, false, undefined, carMode)
    return cam
  }
  const skate = run(false),
    car = run(true)
  assert.ok(car.position.z > skate.position.z + 2 && car.position.y > skate.position.y + 1)
  assert.ok(car.getWorldDirection(new Vector3()).z < -0.6)
})
