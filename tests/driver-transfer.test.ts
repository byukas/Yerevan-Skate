import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { MotorMode } from '../src/player/MotorMode'
import { Physics } from '../src/player/Physics'
import { CarDrive } from '../src/player/CarDrive'
import { departingDriver, transferTime } from '../src/world/DepartingDriver'
import { bumpCrowd, updateTumble, type CrowdContact } from '../src/world/CrowdImpact'
import {
  animateCrowd,
  animateTraffic,
  fleet,
  grabSpeed,
  initMap,
  motor,
  setParkingFilter,
  showArrivalPickup,
  type Citizen,
} from '../src/world/Kentron'
import { JunctionTraffic, intersects, type Pose } from '../src/world/JunctionTraffic'
import { SoundEngine } from '../src/audio/SoundEngine'
const city = JSON.parse(readFileSync('public/kentron.json', 'utf8'))
const dt = 1 / 120
const gas = { throttle: 1, steer: 0, brake: false, boost: false }
const spawned = (x = 0, z = 0, pha = 0) => ({
  x,
  z,
  w: 1.86,
  d: 4.25,
  angle: pha,
  braking: false,
  mph: 0,
  paint: 2,
  live: false,
})
const pose = (c: ReturnType<typeof spawned>): Pose => ({
  x: c.x,
  z: c.z,
  u: -Math.sin(c.angle),
  v: -Math.cos(c.angle),
})
const trace = (t: number, p: Physics) => {
  animateTraffic(t, p.x, p.z)
  animateCrowd(t)
}
function setup(pickup: boolean) {
  initMap(city)
  const sim = new MotorMode(),
    p = new Physics()
  setParkingFilter(sim.validBay)
  showArrivalPickup(pickup)
  trace(0, p)
  return { sim, p }
}
test('Actual Cascade start: ride up to the occupied drop-off, release driver and retain one exact car through the pause', () => {
  const { sim, p } = setup(true)
  const waiting = fleet.find((c) => c.live && c.waitingDriver)!
  assert.deepEqual([waiting.x, waiting.z], [96.82, -533])
  assert.equal(sim.near(p), undefined)
  let i = 0
  for (; i < 450; i++) {
    trace(i * dt, p)
    p.keys.push = i < 340
    p.keys.stop = i >= 340
    p.tick(dt)
  }
  assert.equal(sim.near(p), waiting)
  assert.equal(sim.occupied(waiting), true)
  assert.equal(sim.enter(p, waiting), true)
  assert.ok(sim.active && sim.handover === transferTime)
  assert.equal(sim.exit(p), 'wait')
  const original = [waiting.x, waiting.z, waiting.paint]
  for (let j = 0; j < 62; j++, i++) {
    trace(i * dt, p)
    sim.tickScene(dt)
    sim.tick(p, gas, dt)
  }
  assert.deepEqual([waiting.x, waiting.z, waiting.paint], original)
  assert.ok(departingDriver.live && waiting.doorOpen! > 0.8 && departingDriver.x > waiting.x + 1.5)
  for (let j = 0; j < 112; j++, i++) {
    trace(i * dt, p)
    sim.tickScene(dt)
    sim.tick(p, gas, dt)
  }
  assert.equal(waiting.doorOpen, 0)
  assert.equal(sim.drive.vehicle, waiting)
  assert.ok(waiting.live && p.speed > 2.8)
  assert.ok(!sim.occupied(waiting))
  sim.reset()
  assert.ok(!sim.active && !departingDriver.live && !waiting.live)
})
test('A live traffic slot is never re-issued or moved by the AI, including a cold traffic rebase', () => {
  const c = spawned(),
    other = spawned(),
    sim = new JunctionTraffic([c, other], 2)
  const lane = {
    id: 1,
    path: [
      [0, 0],
      [0, -104],
    ] as [number, number][],
    run: [0, 104],
    length: 104,
    speed: 5,
    phase: 8,
    gap: 240,
  }
  sim.tick(0, 0, 0, [lane])
  assert.ok(sim.isOccupied(c) && c.mph > grabSpeed)
  sim.setManualCar(c)
  assert.equal(sim.isOccupied(c), false)
  c.x = 4
  c.z = -17
  c.mph = 0
  for (let i = 1; i < 425; i++) {
    sim.tick(i * dt, 4, -17, [lane])
    if (other.live) assert.equal(intersects(pose(c), pose(other)), false)
  }
  sim.tick(15, 17, -4, [lane])
  assert.deepEqual([c.x, c.z, c.mph, c.live], [4, -17, 0, true])
  sim.setManualCar(undefined)
  c.live = false
  sim.tick(30, 0, 0, [lane])
  assert.equal(sim.isOccupied(c), true, 'after leaving, spare AI slot refills normally')
})
test('An actual low-speed car on a Yerevan traffic route can be commandeered, but a fast car cannot', () => {
  const { sim, p } = setup(false)
  p.respawn(94, -492)
  let near: ReturnType<typeof sim.near>,
    t = 0
  for (let i = 0; i < 11000; i++) {
    t = i * dt
    trace(t, p)
    const candidate = sim.near(p)
    if (candidate && motor.isOccupied(candidate)) {
      near = candidate
      break
    }
  }
  assert.ok(near && near.mph <= grabSpeed, 'low-speed intersection candidate')
  near.mph = 5.4
  assert.equal(sim.enter(p, near), false)
  assert.ok(!sim.active && motor.isOccupied(near))
  near.mph = 0
  assert.ok(sim.enter(p, near))
  const original = near.paint
  for (let i = 1; i < 190; i++) {
    trace(t + i * dt, p)
    sim.tickScene(dt)
    sim.tick(p, gas, dt)
  }
  assert.equal(sim.drive.vehicle, near)
  assert.ok(near.mph > 1)
  assert.equal(near.paint, original)
  assert.ok(!motor.isOccupied(near) && fleet.filter((c) => c === near).length === 1)
  sim.reset()
})
test('Head-on, same-direction and glancing contacts differ; response is lighter in a car with a stable recoil limit', () => {
  const a: Citizen = { x: 0, z: -0.24, angle: Math.PI, pace: 1.7, live: true }
  const b: Citizen = { x: 0, z: -0.24, angle: 0, pace: 1.7, live: true }
  const c: Citizen = { x: 0.526, z: -0.16, angle: 0, pace: 0, live: true }
  const hit: CrowdContact = { strength: 0, side: 0, relative: 0 }
  const shoot = (p: Citizen) => bumpCrowd([p], 1, 0, 0, 0, -0.1, 0, 8, () => true, undefined, hit)
  shoot(a)
  const strongest = hit.strength
  assert.ok(strongest > 0.8 && !a.hit?.stumble)
  shoot(b)
  assert.ok(hit.strength < strongest && hit.strength > 0.5)
  shoot(c)
  assert.ok(hit.strength < 0.55 && hit.strength > 0 && c.hit?.stumble)
  updateTumble(c, 1.16)
  assert.ok(c.fall! > 0 && c.fall! < 0.5)
  assert.equal(shoot(c), 0, 'sustained overlap has no second impact')
  assert.equal(hit.strength, 0)
  const car = spawned()
  const drive = new CarDrive(),
    skate = new Physics()
  drive.enter(car)
  drive.speed = skate.speed = 12
  drive.hitCrowd(0.8, 1)
  skate.hitCrowd(0.8, 1)
  assert.ok(drive.speed > skate.speed && skate.speed > 7 && skate.landing > 0)
  assert.ok(car.mph > 0)
})
test('Arcade impacts use two different sounds and obey mute plus timing; door has its own short transient', () => {
  const engine = new SoundEngine()
  const pitches: number[] = [],
    volumes: number[] = []
  const param = {
    value: 0,
    setValueAtTime: (n: number) => pitches.push(n),
    exponentialRampToValueAtTime: (n: number) => volumes.push(n),
  }
  const wire = { start: () => {}, stop: () => {}, connect: () => wire }
  const ctx = {
    currentTime: 1,
    state: 'running',
    createOscillator: () => ({ ...wire, frequency: param }),
    createBufferSource: () => ({ ...wire }),
    createBiquadFilter: () => ({ ...wire, frequency: { value: 0 } }),
    createGain: () => ({ ...wire, gain: param }),
  }
  Object.assign(engine, { ctx, out: {}, noise: {} })
  engine.crowdImpact(0.8, true)
  engine.crowdImpact(0.6, false)
  assert.ok(pitches.includes(112) && !pitches.includes(310))
  engine.mute = true
  ctx.currentTime = 2
  engine.crowdImpact(0.9, false)
  engine.door()
  assert.equal(pitches.includes(310) || pitches.includes(390), false)
  engine.mute = false
  engine.crowdImpact(0.9, false)
  engine.door()
  assert.ok(pitches.includes(310) && pitches.includes(390) && volumes.some((x) => x > 0.4))
})
