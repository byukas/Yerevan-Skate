import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CarDrive, type Contact, type SpaceProbe } from '../src/player/CarDrive'
import { bumpCrowd, updateTumble } from '../src/world/CrowdImpact'
import { StreetDamage, streetDamage } from '../src/world/StreetDamage'
import { MotorMode } from '../src/player/MotorMode'
import {
  animateTraffic,
  animateCrowd,
  citizens,
  fleet,
  initMap,
  resetTraffic,
  setParkingFilter,
  type Kentron,
  type Citizen,
  type Decor,
  type Vehicle,
} from '../src/world/Kentron'
import { Physics } from '../src/player/Physics'

const control = { throttle: 0, steer: 0, brake: false, boost: false }
const car = (x = 0, z = 0, angle = 0): Vehicle => ({
  x,
  z,
  angle,
  w: 1.86,
  d: 4.25,
  paint: 2,
  live: true,
  mph: 0,
  braking: false,
})
const pedestrian = (x = 0, z = 0): Citizen => ({ x, z, angle: 0, live: true })
const dt = 1 / 120
const horizontal: SpaceProbe = (_x, z, r, h) => {
  if (z - r >= -3) return true
  if (h) h.nz = 1
  return false
}
const vertical: SpaceProbe = (x, _z, r, h) => {
  if (x - r >= -3) return true
  if (h) h.nx = 1
  return false
}
const empty = () => true
const tickUntil = (d: CarDrive, cars: Vehicle[], clear: SpaceProbe, limit = 350) => {
  for (let i = 0; i < limit; i++) {
    d.tick(dt, control, cars, clear)
    if (d.impact) return i
  }
  return -1
}
test('A fast head-on wall crash gives a short rebound and localized damage; creeping into a wall cannot drain health', () => {
  const c = car(),
    d = new CarDrive()
  d.enter(c)
  d.speed = 16
  const at = tickUntil(d, [c], horizontal)
  assert.ok(at >= 0 && at < 12)
  assert.ok(d.speed < -1.3 && d.speed > -3.2 && c.z > -0.78)
  assert.ok(c.damage! > 0.18 && c.frontDamage! > 0.25)
  assert.equal(c.rearDamage ?? 0, 0)
  const health = c.damage
  for (let i = 0; i < 720; i++) d.tick(dt, { ...control, throttle: 1 }, [c], horizontal)
  assert.equal(c.damage, health)
  assert.ok(Math.abs(d.speed) < 0.1 && c.z > -0.8)
})
test('A shallow scrape slides along a wall with most tangential momentum and only low/no extra damage', () => {
  const c = car(-1.46, 0, 0.2),
    d = new CarDrive()
  d.enter(c)
  d.speed = 15
  for (let i = 0; i < 70; i++) {
    d.tick(dt, control, [c], vertical)
    assert.ok(c.x > -1.64)
  }
  assert.ok(c.z < -6 && c.mph > 8, JSON.stringify(c))
  assert.ok((c.damage ?? 0) < 0.07)
})
test('Parked traffic blocks an oriented rebound without interpenetration; damage can disable a car and reset restores control', () => {
  const c = car(),
    d = new CarDrive(),
    other = car(0, -5)
  d.enter(c)
  d.speed = 19
  assert.ok(tickUntil(d, [c, other], empty) > 0)
  assert.ok(c.mph < 5 && c.z > -0.6 && c.damage! > 0)
  for (let j = 0; j < 6 && (c.damage ?? 0) < 1; j++) {
    for (let i = 0; i < 80; i++) d.tick(dt, control, [c], empty)
    c.z = 0
    d.speed = 25
    tickUntil(d, [c], horizontal)
  }
  assert.ok((c.damage ?? 0) >= 1 && d.disabledNow)
  for (let i = 0; i < 500; i++) d.tick(dt, { ...control, throttle: 1 }, [c], empty)
  assert.equal(d.speed, 0)
  assert.ok(c.mph < 0.09)
  d.leave()
  const replacement = car(0, 8)
  d.enter(replacement)
  for (let i = 0; i < 75; i++) d.tick(dt, { ...control, throttle: 1 }, [replacement], empty)
  assert.ok(d.speed > 3 && !d.disabledNow)
})
test('Wood benches and newspaper cabinets break, notify visuals only once, and reset; lamp posts stay solid', () => {
  const scene = new StreetDamage(),
    bench: Decor = [0, -3, 0, 1, 1],
    box: Decor = [5, 7, 0, 1, 2],
    hydrant: Decor = [1, -4, 0, 1, 0]
  let notices = 0
  scene.changed = () => notices++
  assert.equal(scene.strike(bench, 5.5), false)
  assert.equal(scene.strike(hydrant, 19), false)
  const c = car(),
    d = new CarDrive()
  d.enter(c)
  d.speed = 11
  const probe: SpaceProbe = (_x, z, r, hit) => {
    if (z - r >= -3 || scene.isBroken(bench)) return true
    if (hit) {
      hit.nz = 1
      hit.prop = bench
    }
    return false
  }
  for (let i = 0; i < 80; i++) d.tick(dt, control, [c], probe, scene.strike)
  assert.ok(scene.isBroken(bench))
  assert.ok(c.z < -4.5 && !c.damage)
  assert.ok(scene.strike(box, 5) && scene.isBroken(box))
  assert.equal(scene.strike(box, 10), true)
  assert.equal(notices, 2)
  scene.reset()
  assert.ok(!scene.isBroken(bench) && !scene.isBroken(box))
  assert.equal(notices, 4)
})
test('Car and skate contacts cause recoverable falls, not repeated hits or hits from jumps above the actor', () => {
  const s = pedestrian(0, -0.5)
  assert.equal(bumpCrowd([s], 1, 0, 0, 0, -0.13, 0.9, 12, empty), 0)
  assert.equal(bumpCrowd([s], 1, 0, 0, 0, -0.13, 0, 12, empty), 1)
  assert.equal(bumpCrowd([s], 1.1, 0, 0, 0, -0.13, 0, 12, empty), 0)
  updateTumble(s, 1.46)
  assert.ok(s.fall! > 0.9)
  updateTumble(s, 3.88)
  assert.ok(!s.hit && !s.fall)
  const q = pedestrian(1.25, -2.15)
  const c = car(0, -0.13)
  assert.equal(bumpCrowd([q], 5, 0, 0, 0, -0.13, 0, 9, empty), 0, 'skate cannot reach the side')
  assert.equal(
    bumpCrowd([q], 5, 0, 0, 0, -0.13, 0, 9, empty, c),
    1,
    'car touches the pedestrian with its bumper',
  )
  updateTumble(q, 5.46)
  assert.ok(q.fall! > 0.7)
  updateTumble(q, 7.8)
  assert.equal(q.fall, 0)
})
test('Live Yerevan map preserves street selection, traffic/crowd state and restores real prop damage and fresh cars at restart', () => {
  const map: Kentron = JSON.parse(readFileSync('public/kentron.json', 'utf8'))
  initMap(map)
  const sim = new MotorMode(),
    p = new Physics()
  setParkingFilter(sim.validBay)
  animateTraffic(0, p.x, p.z)
  animateCrowd(0)
  const c = sim.starter(p)!
  assert.ok(c.live)
  sim.enter(p, c)
  const bench = map.furniture.find((e) => e[4] === 1)!
  assert.ok(streetDamage.strike(bench, 20))
  const person = citizens.find((e) => e.live)!
  assert.ok(person)
  const ox = person.x,
    oz = person.z
  assert.ok(bumpCrowd([person], 0, ox, oz + 0.33, ox, oz + 0.13, 0, 8, empty))
  c.damage = 0.87
  c.frontDamage = 0.9
  sim.reset()
  resetTraffic()
  assert.equal(sim.active, false)
  assert.equal(c.damage, 0)
  assert.ok(citizens.every((a) => !a.hit))
  assert.equal(streetDamage.isBroken(bench), false)
  animateTraffic(0)
  assert.ok(fleet.some((v) => v.live))
})
