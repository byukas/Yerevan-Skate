import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Boundary } from '../src/world/Boundary'
import { CityStream, type Manifest } from '../src/world/CityStream'
import {
  atlas,
  initMap,
  extent,
  idx,
  regions,
  blocked,
  surfaceY,
  validMove,
  streetMatch,
  nearby,
  animateTraffic,
  fleet,
  resetTraffic,
  type Kentron,
  type XY,
} from '../src/world/Kentron'
import { Physics } from '../src/player/Physics'
import { MissionManager } from '../src/missions/MissionManager'
import { rails, surfaces, inside } from '../src/world/Map'
import { landingRadius } from '../src/world/SafeTravel'

const core = JSON.parse(readFileSync('public/kentron.json', 'utf8'))
const get = (name: string) => readFileSync('public/city/' + name)
const read = async (name: string) => new Uint8Array(get(name))
const data: Manifest & { stats: Record<string, number> } = JSON.parse(get('index.json').toString())
const decode = <T>(file: string): T => JSON.parse(gunzipSync(get(file + '.json.gz')).toString())
const make = () => {
  initMap(core)
  return new CityStream(data, read)
}

test('Administrative rings, exterior, holes and detached land remain distinct; no 256-cell wraparound', () => {
  const ring = (x: number, z: number, w: number): XY[] => [
    [x, z],
    [x + w, z],
    [x + w, z + w],
    [x, z + w],
  ]
  const b = new Boundary([[ring(-10, -10, 20), ring(-1, -1, 2)], [ring(20, 20, 7)]])
  assert.equal(b.contains(0, 0), false)
  assert.equal(b.contains(4, -3), true)
  assert.equal(b.contains(17, 13), false)
  assert.equal(b.contains(22, 24), true)
  assert.equal(b.contains(28, 28), false)
  assert.notEqual(idx(-8192, 32), idx(0, 0))
  const set = new Set<number>()
  for (let i = -425; i < 300; i++) for (let j = -225; j < 425; j++) set.add(idx(i * 32, j * 32))
  assert.equal(set.size, 725 * 650)
})
test('All listed city files carry complete DEM; adjacent border samples match across every direction', () => {
  const borders = new Map<string, number>()
  const roads = new Set<string>(core.roads.map((v: any) => v[0])),
    houses = new Set<string>(core.buildings.map((v: any) => v[0]))
  assert.equal(data.districts.length, 12)
  assert.equal(data.polygons.length, 2)
  assert.equal(data.tiles.length, 440)
  let shared = 0,
    total = 0,
    max = 0
  for (const [i, j] of data.tiles) {
    const f = get(i + '_' + j + '.json.gz')
    max = Math.max(f.length, max)
    total += f.length
    const t: Kentron = JSON.parse(gunzipSync(f).toString())
    assert.deepEqual(
      [t.x0, t.z0, t.dem.columns, t.dem.rows, t.dem.step, t.dem.heights.length],
      [i * 800, j * 800, 41, 41, 20, 1681],
    )
    assert.ok(t.dem.heights.every(Number.isFinite))
    assert.equal(t.cars.length, t.locks.length)
    for (const r of t.roads) roads.add(r[0])
    for (const h of t.buildings) houses.add(h[0])
    for (const n of t.quiet) assert.ok(t.roads[n])
    for (const c of t.crossings) assert.ok(t.roads[c[7]])
    for (let u = 0; u <= 40; u++)
      for (let v = 0; v <= 40; v++) {
        const x = t.x0 + 20 * u,
          z = t.z0 + 20 * v,
          y = t.dem.heights[41 * v + u]
        if (x >= -1200 && x <= 1200 && z >= -1600 && z <= 3600)
          assert.equal(y, core.dem.heights[((z + 1600) / 20) * 121 + (x + 1200) / 20])
        if (u && u !== 40 && v && v !== 40) continue
        const k = x + z * 1e5 + ''
        if (borders.has(k)) {
          assert.equal(y, borders.get(k))
          shared++
        }
        borders.set(k, y)
      }
  }
  assert.ok(shared > 20000)
  assert.equal(houses.size, data.stats.buildings)
  assert.equal(roads.size, data.stats.roads)
  console.log(
    'City tiles',
    data.tiles.length,
    'bytes',
    total,
    'largest',
    max,
    'DEM border pairs',
    shared,
    'unique buildings',
    houses.size,
    'roads',
    roads.size,
  )
})
test('Boot and missions do not download outer streets; map overview and local roads are loaded on demand', async () => {
  initMap(core)
  const calls: string[] = []
  const world = await CityStream.open(undefined, async (f) => {
    calls.push(f)
    return read(f)
  })
  world.update(93, -509, 0)
  world.update(106, -666, 2000)
  assert.deepEqual(calls, ['index.json'])
  assert.equal(world.resident, 0)
  assert.deepEqual([extent.left, extent.north, extent.right, extent.south], data.bounds)
  const all = await world.roads(0, 0, 19000, 19000, 0.04)
  assert.ok(all.length > data.stats.overview)
  assert.deepEqual(calls, ['index.json', 'overview.json.gz'])
  const d = data.districts.find((d) => d.name === 'Аван')!
  const local = await world.roads(d.x, d.z, 195, 139, 2.6)
  assert.ok(local.some((r) => r[4] === d.road))
  assert.ok(world.cached > 0 && world.cached <= 4)
  assert.equal(world.resident, 0)
  assert.equal(validMove(d.x, d.z), false)
})
test('12 district launches find actual streets, no wall/rail/vehicle placement, both LRU budgets stay bounded', async () => {
  const world = make()
  const initial = regions.size
  const p = new Physics(),
    m = new MissionManager(p)
  m.start(0)
  m.action()
  const before = JSON.stringify(m.book)
  for (let step = 0; step < 2; step++)
    for (const d of data.districts) {
      assert.ok(world.inside(d.x, d.z), d.name)
      const spot = await world.prepare(d.x, d.z)
      assert.ok(spot.distance <= 10, d.name + ' ' + JSON.stringify(spot))
      assert.equal(JSON.stringify(m.book), before)
      assert.equal(world.accept(spot), true)
      assert.equal(world.accept(spot), false)
      m.start(-1, false)
      p.respawn(spot.x, spot.z, spot.a)
      resetTraffic()
      animateTraffic(7, p.x, p.z)
      assert.equal(m.id, -1)
      assert.equal(m.result, 0)
      assert.ok(!blocked(p.x, p.z, 0.82))
      assert.ok(fleet.every((c) => !c.live || Math.hypot(p.x - c.x, p.z - c.z) > 2.7))
      assert.ok(rails.every((r) => Math.abs(p.x - r.x) > 1 || p.z < r.end - 1 || p.z > r.z + 1))
      assert.ok(surfaces.every((s) => !inside(p, s, 0.79)))
      assert.ok(Number.isFinite(surfaceY(p.x, p.z)))
      let actual = 0
      nearby(p.x, p.z, 15, (c) => {
        actual += c.strips.filter((s) => s.name === d.road).length
      })
      assert.ok(actual > 0, d.name + ' ' + d.road)
      p.keys.push = true
      for (let i = 0; i < 120; i++) {
        animateTraffic(7 + i / 120, p.x, p.z)
        p.tick(1 / 120)
      }
      assert.ok(Math.hypot(p.x - spot.x, p.z - spot.z) > 1, d.name)
      assert.ok(world.resident <= 14 && world.cached <= 20 && regions.size <= initial + 14 * 25 * 25)
    }
  assert.equal(JSON.stringify(m.book), before)
  const returned = await world.prepare(93, -509)
  assert.ok(world.accept(returned))
  assert.match(streetMatch(returned.x, returned.z).name, /Таманяна/)
})
test('Unavailable, out-of-city and stale loads never move the rider or change an active mission', async () => {
  initMap(core)
  let reject = true,
    reads = 0
  const world = new CityStream(data, async (f) => {
    reads++
    if (reject) throw Error('test offline')
    return read(f)
  })
  const p = new Physics(),
    m = new MissionManager(p)
  m.start(0)
  m.action()
  const before = [p.x, p.z, p.a, m.id, m.stage, m.clock, m.book.wins, m.book.cash]
  const d = data.districts.find((d) => d.name === 'Давташен')!
  await assert.rejects(world.prepare(-13590, -7190), /границ/)
  assert.equal(reads, 0)
  await assert.rejects(world.prepare(d.x, d.z), /Не удалось загрузить/)
  assert.equal(world.resident, 0)
  assert.equal(validMove(d.x, d.z), false)
  reject = false
  const late = world.prepare(d.x, d.z)
  const current = world.prepare(93, -509)
  await assert.rejects(late, /другая точка/)
  const spot = await current
  world.cancel()
  assert.equal(world.accept(spot), false)
  assert.deepEqual([p.x, p.z, p.a, m.id, m.stage, m.clock, m.book.wins, m.book.cash], before)
  assert.ok((await world.prepare(d.x, d.z)).distance < landingRadius)
})
import { decode as decodePlaces, mergeSnapshot, PlaceIndex, type Snapshot } from '../src/world/Venues'
import { buildShopIndex, type FrontPlan } from '../src/world/Frontages'

test('Ride continuously across the former 2.7 edge and a separate outer tile seam; correct street, loaded neighbours, no respawn', async () => {
  const world = make()
  for (const [id, A, B, boundary] of [
    ['w1178182370', [318.73, -1432.8], [473.63, -1645.73], -1600],
    ['w26282047', [303.1, 4906.22], [320.6, 4665.25], 4800],
  ] as const) {
    const sx = B[0] - A[0],
      sz = B[1] - A[1],
      xAt = (z: number) => A[0] + (sx * (z - A[1])) / sz
    const z = boundary + 33,
      x = xAt(z)
    const roads = await world.roads(x, z, 90, 120, 2),
      line = roads.find((r) => r[0] === id)
    assert.ok(line)
    const landing = await world.prepare(x, z)
    assert.ok(world.accept(landing))
    assert.ok(landing.distance < 4)
    const p = new Physics()
    p.respawn(landing.x, landing.z, Math.atan2(sx, -sz))
    resetTraffic()
    p.keys.push = true
    let y = surfaceY(p.x, p.z),
      crossing = 0,
      onStreet = 0
    for (let i = 0; i < 120 * 10; i++) {
      const prior = p.z
      if (i % 4 === 0) world.update(p.x, p.z, (i * 1000) / 120)
      if (i % 4 === 0) animateTraffic(i / 120, p.x, p.z)
      p.tick(1 / 120)
      if (prior >= boundary && p.z < boundary) crossing++
      assert.ok(Math.abs(surfaceY(p.x, p.z) - y) < 0.1)
      y = surfaceY(p.x, p.z)
      if (i % 120 === 0 && streetMatch(p.x, p.z).name === line[4]) onStreet++
    }
    assert.equal(crossing, 1)
    assert.ok(p.z < boundary - 18, JSON.stringify([id, p.z]))
    assert.ok(onStreet >= 7, id + ' ' + onStreet)
    console.log('Continuous ride', line[4], landing.z, p.z)
  }
})
test('Original and extension POIs use separate street dictionaries and maintain exact address / facade references', () => {
  const old = (file: string) => JSON.parse(gunzipSync(readFileSync('public/' + file + '.json.gz')).toString())
  const main: Snapshot = old('places')
  const plus = decode<Snapshot>('places')
  const plan = decode<FrontPlan>('frontages')
  const full = mergeSnapshot(main, plus),
    places = decodePlaces(full)
  assert.equal(full.places.length, 6815)
  assert.deepEqual(places.slice(0, main.places.length), decodePlaces(main))
  assert.deepEqual(places.slice(main.places.length), decodePlaces(plus))
  assert.equal(new Set(places.map((p) => p.id)).size, 6815)
  const mounted = buildShopIndex(plus, plan)
  assert.equal(mounted.size, 2021)
  const existing = buildShopIndex(main, old('frontages'))
  for (const house of mounted.keys()) assert.equal(existing.has(house), false)
  const ids = new Set<string>()
  for (const house of mounted.values())
    for (const bay of house.values()) for (const p of bay.plates.flat()) ids.add(p.id)
  assert.equal(ids.size, 3036)
  const directory = new PlaceIndex(full)
  for (const p of places.slice(3137).filter((_, i) => i % 113 === 0)) {
    assert.ok(directory.filter(p, 'all', '', false).some((r) => r.id === p.id))
  }
})
test('Shared seams omit only known conflicting core fixtures and clip, not erase, six long routes', () => {
  const world = make()
  const ids = world.manifest.omit!
  const original = {
    lamps: new Set(ids.furniture!.map((i) => atlas.furniture[i])),
    parking: new Set(ids.parked),
    edges: new Set(ids.edges),
    routes: new Set(ids.cars),
  }
  assert.deepEqual(
    Object.values(original).map((v) => v.size),
    [120, 35, 342, 4],
  )
  const seen = new Set<number>()
  for (const c of regions.values()) {
    assert.ok(c.lights.every((o) => !original.lamps.has(o)))
    assert.ok(c.parked.every((o) => !original.parking.has(o.id)))
    assert.ok(c.edges.every((o) => !original.edges.has(o[5] ?? -1)))
    assert.ok(c.drives.every((o) => !original.routes.has(o.id)))
    for (const l of c.drives) {
      const trim = world.manifest.trimCars?.[l.id]
      if (!trim) continue
      seen.add(l.id)
      assert.deepEqual(l.path, trim)
      assert.ok(l.length > 75 && l.length === l.run.at(-1))
      assert.notDeepEqual(l.path, atlas.cars[l.id][0])
    }
  }
  assert.equal(seen.size, 6)
})
