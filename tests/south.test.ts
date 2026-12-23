import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  initMap,
  atlas,
  extent,
  blocked,
  streetMatch,
  animateTraffic,
  fleet,
  surfaceY,
  type XY,
} from '../src/world/Kentron'
import { station, south, avenueWays } from '../src/world/South'
import { Physics } from '../src/player/Physics'
const snapshot = JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8'))
initMap(snapshot)
const dt = 1 / 120
test('Tigran Mets: the old south limit is traversable at speed with live traffic, correct street and terrain', () => {
  assert.deepEqual(extent, { left: -1200, right: 1200, north: -1600, south: 3600 })
  const { x, z, a } = south.avenue
  assert.ok(z < 1600)
  let moving = 0
  for (const t of [0, 1, 3, 5, 8, 12, 17, 23, 29, 34, 48, 57, 100]) {
    const p = new Physics()
    let falls = 0
    p.notify = (e) => {
      if (e.type === 'fall') falls++
    }
    p.respawn(x, z, a)
    p.keys.push = true
    let y = surfaceY(x, z)
    for (let i = 0; i < 120 * 6; i++) {
      animateTraffic(t + i * dt, p.x, p.z)
      if (fleet.some((c) => c.live && c.mph > 0.3 && c.z > 1600)) moving++
      p.tick(dt)
      assert.ok(Math.abs(surfaceY(p.x, p.z) - y) < 0.06)
      y = surfaceY(p.x, p.z)
      if (!(i % 120)) assert.equal(streetMatch(p.x, p.z).name, 'проспект Тиграна Меца')
    }
    assert.equal(falls, 0)
    assert.ok(p.z > 1626 && p.speed > 10)
  }
  assert.ok(moving > 600)
})
test('OSM relation 17797379 and the station drop share an open, rideable square', () => {
  const building = atlas.buildings.find((b) => b[0] === station.id)
  assert.equal(building?.[4], 'train_station')
  assert.deepEqual(building?.[3][0][11], [station.x, station.z])
  const { x, z, a } = south.square
  assert.equal(streetMatch(x, z).name, 'Ереванский вокзал')
  const p = new Physics()
  p.respawn(x, z, a)
  p.keys.push = true
  for (let i = 0; i < 120 * 7; i++) {
    animateTraffic(12 + i * dt, p.x, p.z)
    p.tick(dt)
    assert.ok(!blocked(p.x, p.z, 0.42))
  }
  assert.ok(p.x < -432 && p.speed > 10)
  assert.ok(blocked(station.x - 0.54, station.z))
})
test('Continuous southbound OSM road from Republic Square to the station: 2500+ m under live physics, no teleports', () => {
  initMap(snapshot)
  const points: XY[] = []
  let length = 0
  for (const id of avenueWays) {
    const road = atlas.roads.find((v) => v[0] === id)!
    assert.equal(road[4], 'проспект Тиграна Меца')
    if (points.length) assert.deepEqual(road[3][0], points[points.length - 1])
    points.push(...road[3].slice(points.length ? 1 : 0))
  }
  assert.equal(avenueWays.size, 20)
  assert.equal(points.length, 66)
  const path: XY[] = []
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1],
      sx = points[i][0] - x,
      sz = points[i][1] - z,
      d = Math.hypot(sx, sz)
    length += d
    const n = Math.ceil(d)
    for (let j = 0; j < n; j++) {
      const u = x + (sx * j) / n,
        v = z + (sz * j) / n
      assert.ok(!blocked(u, v, 0.8))
      path.push([u, v])
    }
  }
  assert.ok(Math.abs(length - 2509.98) < 0.1)
  path.push(points[points.length - 1])
  const [x, z] = path[0],
    p = new Physics()
  p.respawn(x, z, Math.atan2(path[5][0] - x, z - path[5][1]))
  p.keys.push = true
  let closest = 0,
    falls = 0
  p.notify = (e) => {
    if (e.type === 'fall') falls++
  }
  const dist = ([u, v]: XY) => Math.hypot(p.x - u, p.z - v)
  let frames = 0
  for (; frames < 120 * 300; frames++) {
    if (frames % 4 === 0) animateTraffic(frames * dt, p.x, p.z)
    while (closest + 1 < path.length && dist(path[closest + 1]) < dist(path[closest])) closest++
    if (dist(path[path.length - 1]) < 2) break
    const [u, v] = path[Math.min(path.length - 1, closest + 12)]
    const da = Math.atan2(u - p.x, p.z - v) - p.a
    const error = Math.atan2(Math.sin(da), Math.cos(da)) - 0.145 * p.steer
    p.keys.right = error > 0.015
    p.keys.left = error < -0.015
    p.tick(dt)
    assert.ok(Math.hypot(p.x - path[closest][0], p.z - path[closest][1]) < 6)
  }
  console.log(
    'Tigran Mets',
    Math.round(length),
    'metres, seconds',
    Math.round(frames * dt),
    'traffic contacts',
    falls,
    'position',
    p.x,
    p.z,
  )
  assert.ok(frames < 120 * 300)
  assert.ok(p.z > 3200 && p.x < -320)
})
test('Arshakunyats remains a distinct playable seam, not only the featured Tigran Mets road', () => {
  initMap(snapshot)
  const road = atlas.roads.find((r) => r[0] === 'w134193892')!
  assert.equal(road[4], 'проспект Аршакуняц')
  const at = (z: number) => {
    const i = road[3].findIndex((v) => v[1] > z)
    const [x0, z0] = road[3][i - 1],
      [x1, z1] = road[3][i]
    return x0 + ((x1 - x0) * (z - z0)) / (z1 - z0)
  }
  const p = new Physics()
  p.respawn(at(1572), 1572, Math.atan2(at(1634) - at(1572), -62))
  p.keys.push = true
  for (let i = 0; i < 120 * 10; i++) {
    animateTraffic(5 + i * dt, p.x, p.z)
    p.tick(dt)
    if (i % 120 === 0) assert.equal(streetMatch(p.x, p.z).name, 'проспект Аршакуняц')
  }
  assert.ok(p.z > 1630)
})
