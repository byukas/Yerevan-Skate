import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  initMap,
  fleet,
  animateTraffic,
  motor,
  atlas,
  type Vehicle,
  type Lane,
  type XY,
  nearby,
} from '../src/world/Kentron'
import { JunctionTraffic, poseAt } from '../src/world/JunctionTraffic'
import { stripes } from '../src/world/RoadPaint'

const snapshot = JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8'))
initMap(snapshot)
test('Road paint uses OSM crossing nodes: curb to curb, not a stripe at the start of every way', () => {
  assert.equal(atlas.crossings.length, 519)
  const nodes = new Set<number>()
  for (const row of atlas.crossings) {
    const [x, z, theta, width, band, skew, style, index, node] = row
    assert.equal(atlas.roads[index][2], width)
    assert.ok(style >= 1 && style <= 3 && !nodes.has(node))
    nodes.add(node)
    const ux = Math.cos(theta),
      uz = Math.sin(theta)
    const bars = stripes(row)
    assert.ok(bars.length >= 3)
    assert.ok(Math.abs(bars[0].offset - bars[0].thickness / 2 + width * 0.5 - 0.08) < 1e-5)
    assert.ok(Math.abs(bars.at(-1)!.offset + bars[0].thickness / 2 - width * 0.5 + 0.08) < 1e-5)
    for (const s of bars) {
      assert.ok(s.band > s.thickness * 2 && s.angle === theta)
      assert.ok(Math.abs((s.x - x) * ux + (s.z - z) * uz - skew * s.offset) < 0.001)
      assert.ok(Math.abs((s.x - x) * -uz + (s.z - z) * ux - s.offset) < 0.001)
    }
    let count = 0
    nearby(x, z, 1, (q) => (count += q.crossings.filter((c) => c === row).length))
    assert.equal(count, 1)
  }
  assert.ok(nodes.has(5026177388)) // Tamanyan, above Isahakyan
  assert.ok(nodes.has(7343746539)) // Isahakyan
  assert.ok(!nodes.has(4833451430) && !nodes.has(4833451431)) // unmarked at Moskovyan
  assert.ok(atlas.edges.some((d) => d[4] === 1))
  assert.ok(atlas.edges.some((d) => d[4] === 2))
})
test('Directed lanes use the two opposite one-way streets at Cascade, without stale wrong-way copies', () => {
  const lanes = new Set<Lane>()
  nearby(118, -546, 42, (c) => c.drives.forEach((l) => lanes.add(l)))
  for (const [target, sense] of [
    [94, 1],
    [139, -1],
  ]) {
    const seen = []
    for (const l of lanes)
      for (let i = 0; i < l.length; i += 1) {
        const p = poseAt(l, i, { x: 0, z: 0, u: 0, v: 0 })
        if (Math.hypot(p.x - target, p.z + 546) < 2.8) seen.push(Math.sign(p.v))
      }
    assert.ok(seen.length >= 4 && seen.every((q) => q === sense))
  }
  assert.equal(atlas.locks.length, atlas.cars.length)
  assert.equal(new Set(atlas.locks.flat().map((a) => a[0])).size, 26)
})
// Independent four-axis separating test, covering the game's projecting trim.
// Evaluate actual published poses, never use the planner's predicted samples.
function check(pool: Vehicle[]) {
  for (let i = 0; i < pool.length; i++) {
    const a = pool[i]
    if (!a.live) continue
    for (let j = i + 1; j < pool.length; j++) {
      const b = pool[j]
      if (!b.live || Math.hypot(a.x - b.x, a.z - b.z) > 5.1) continue
      const extent = (c: Vehicle, h: number) =>
        2.19 * Math.abs(Math.cos(h - c.angle)) + 1.09 * Math.abs(Math.sin(h - c.angle))
      assert.ok(
        [a.angle, b.angle, a.angle + Math.PI / 2, b.angle + Math.PI / 2].some(
          (h) =>
            Math.abs((a.x - b.x) * Math.sin(h) + (a.z - b.z) * Math.cos(h)) > extent(a, h) + extent(b, h),
        ),
        JSON.stringify([a, b]),
      )
    }
  }
}
test('Repeated crossings + spawn at a busy junction: unimpeded progress after each grant', () => {
  const car = (): Vehicle => ({
    x: 0,
    z: 0,
    angle: 0,
    paint: 0,
    live: false,
    mph: 0,
    w: 1.86,
    d: 4.25,
    braking: false,
  })
  const pool = Array.from({ length: 18 }, car)
  const engine = new JunctionTraffic(pool)
  function lane(id: number, a: XY, b: XY): Lane {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    return { id, path: [a, b], phase: 14, gap: 23, length, run: [0, length], speed: 8 }
  }
  const lanes = [
    lane(0, [-68, 1.72], [68, 1.72]),
    lane(1, [68, -1.72], [-68, -1.72]),
    lane(2, [-1.7, -68], [-1.7, 68]),
    lane(3, [1.7, 68], [1.7, -68]),
  ]
  for (const l of lanes) l.locks = [[0, 60, 76]]
  // Two parking bays with the same location must never create duplicate bodies.
  for (let i = 14; i <= 15; i++) Object.assign(pool[i], { x: 10, z: 14, live: true })
  engine.park()
  assert.equal(pool.filter((c) => c.live).length, 1)
  const passed = [false, false, false, false]
  let sawBrake = false
  for (let i = 0; i < 76 * 36; i++) {
    engine.tick(i / 36, 0, 0, lanes)
    check(pool)
    for (const v of pool.slice(0, 14)) {
      if (!v.live) continue
      if (v.braking) sawBrake = true
      if (v.x > 17 && v.z === 1.72) passed[0] = true
      if (v.x < -17 && v.z === -1.72) passed[1] = true
      if (v.z > 17 && v.x === -1.7) passed[2] = true
      if (v.z < -17 && v.x === 1.7) passed[3] = true
    }
  }
  assert.ok(sawBrake && engine.stats.stops > 0 && engine.stats.braked > 10)
  assert.ok(engine.stats.left > 12 && engine.stats.born > 25, JSON.stringify(engine.stats))
  assert.ok(passed.every(Boolean), JSON.stringify(passed))
  assert.ok(engine.stats.limitWait < 22, JSON.stringify(engine.stats))
})
test('Real seeded streets, parked cars, zone changes and 38,000+ pose snapshots have no overlapping vehicles', () => {
  initMap(snapshot)
  let checks = 0,
    driving = 0
  for (const [x, z] of [
    [98, -599],
    [94, -509],
    [21, -490],
    [53, 305],
    [72.03, -313.95],
    [-138.81, -444.32],
    [830, -300],
    [-616.3, -122.23],
    [83.86, -402.76],
    [730, -620],
    [-51, 1600],
    [-82, 2098],
    [-374, 3163],
  ]) {
    const progress = motor.stats.progress
    motor.stats.limitWait = 0
    for (let i = 0; i < 106 * 25; i++) {
      animateTraffic(i / 25, x, z)
      check(fleet)
      checks++
      driving += fleet.filter((v) => v.live && v.mph > 0.2).length
    }
    assert.ok(motor.stats.progress - progress > 1400, JSON.stringify([x, z, motor.stats.progress - progress]))
    assert.ok(motor.stats.limitWait < 15, JSON.stringify([x, z, motor.stats.limitWait]))
  }
  for (let i = 0; i < 4500; i++) {
    const t = i / 30
    animateTraffic(t, 93 + 14 * Math.sin(0.4 * t), -609 + t * 8)
    check(fleet)
    checks++
  }
  console.log(
    'Real traffic: checked frames',
    checks,
    'moving per sample',
    (driving / 34450).toFixed(1),
    motor.stats,
  )
  assert.ok(motor.stats.stops > 0 && motor.stats.braked > 50 && driving / 34450 > 4)
})

if (process.env.STRESS_ROADS === '1') {
  test('All surveyed markings: traffic clearance and no prolonged deadlock', () => {
    initMap(snapshot)
    let frames = 0
    let wait = 0
    for (const [x, z] of atlas.crossings) {
      motor.stats.limitWait = 0
      for (let i = 0; i < 55 * 12; i++) {
        animateTraffic(i / 12, x, z)
        check(fleet)
        frames++
      }
      wait = Math.max(wait, motor.stats.limitWait)
      assert.ok(motor.stats.limitWait < 16, JSON.stringify([x, z, motor.stats.limitWait]))
    }
    console.log('Traffic clearance:', { frames, wait })
  })
}

test('Streaming across all districts retains deterministic traffic headway and active motion', async () => {
  const { CityStream } = await import('../src/world/CityStream')
  const { resetTraffic } = await import('../src/world/Kentron')
  initMap(snapshot)
  const world = await CityStream.open(
    undefined,
    async (f) => new Uint8Array(readFileSync('public/city/' + f)),
  )
  let frames = 0,
    active = 0
  for (const district of world.manifest.districts) {
    const spot = await world.prepare(district.x, district.z)
    assert.ok(world.accept(spot))
    resetTraffic()
    const distance = motor.stats.progress
    for (let i = 0; i < 25 * 36; i++) {
      animateTraffic(i / 25, spot.x, spot.z)
      check(fleet)
      frames++
    }
    if (motor.stats.progress - distance > 35) active++
  }
  assert.equal(frames, 10800)
  assert.ok(active >= 10, active + ' districts with moving vehicles')
  console.log('Streaming traffic: districts with active motion', active, 'states', frames)
})
