import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { readPeriod, savePeriod, periodKey } from '../src/scene/Period'
import { SunlitMaterials, daylightSky } from '../src/scene/Daylight'
import {
  initMap,
  atlas,
  streetMatch,
  StreetTracker,
  finish,
  park,
  start,
  animateTraffic,
} from '../src/world/Kentron'
import { Physics } from '../src/player/Physics'
import { MissionManager } from '../src/missions/MissionManager'
initMap(JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8')))
test('Street names come from actual local OSM geometry; no 94 m distant match or bus-stop substitution', () => {
  assert.equal(atlas.roads.filter((r) => r[4]).length, 1420)
  assert.equal(streetMatch(start.x, start.z).matched, 'улица Таманяна')
  assert.equal(streetMatch(49, 308).matched, 'Северный проспект')
  assert.equal(streetMatch(56, 299).matched, 'улица Пушкина')
  assert.equal(streetMatch(101, -488).matched, 'улица Московян')
  const cascade = streetMatch(finish.x, finish.z)
  assert.equal(cascade.name, 'улица Таманяна')
  assert.equal(cascade.area, 'Каскад')
  assert.match(streetMatch(park.x, park.z).area, /Опера/)
  assert.equal(streetMatch(-78, 663).name, 'Площадь Республики')
  const court = streetMatch(75, -535)
  assert.equal(court.matched, '')
  assert.equal(court.name, 'Кентрон')
  assert.equal(streetMatch(74, -502).area, 'Рядом с улицей')
  const names = new Set(atlas.roads.filter((r) => r[1] !== 'bus_stop').map((r) => r[4]))
  for (let x = -1200; x < 1200; x += 27)
    for (let z = -1600; z < 3600; z += 33) {
      const a = streetMatch(x, z)
      if (a.matched) assert.ok(names.has(a.name))
    }
})
test('Stable at a junction, switches on the turn and resets on mission teleport', () => {
  const tr = new StreetTracker()
  for (const [x, z] of [
    [90.7, -496],
    [90.3, -494],
    [90.2, -492],
    [90.3, -491],
    [90.27, -490.39],
    [90.18, -490.51],
    [90.37, -490.35],
    [90.28, -490.4],
  ])
    assert.equal(tr.track(x, z).matched, 'улица Таманяна')
  for (const [x, z] of [
    [92, -490.28],
    [93, -490.27],
    [94, -490.24],
    [95, -490.16],
    [98, -490.09],
    [101, -489.9],
  ])
    assert.equal(tr.track(x, z).matched, 'улица Московян')
  for (const [x, z] of [
    [48, 311],
    [48, 307],
    [48, 303],
    [49, 299],
    [49.4, 297],
    [49.5, 294],
    [49.7, 293],
    [49.8, 290],
    [50.2, 287],
  ])
    assert.equal(tr.track(x, z).matched, 'Северный проспект')
})
test('Physical free rider turns from Tamanyan into Moskovyan without jumping the map', () => {
  const rider = new Physics(),
    tr = new StreetTracker()
  const seen: string[] = []
  for (let i = 0; i < 560; i++) {
    rider.keys.right = i < 137
    rider.keys.push = i >= 137 && i < 423
    rider.keys.stop = i >= 423
    animateTraffic(i / 120, rider.x, rider.z)
    rider.tick(1 / 120)
    if (i % 10 === 0) {
      const n = tr.track(rider.x, rider.z).matched
      if (n !== seen.at(-1)) seen.push(n)
    }
  }
  assert.deepEqual(seen, ['улица Таманяна', 'улица Московян'])
})
test('Night by default, separate optional preference and unchanged existing 2.0 wallet', () => {
  const cash = '{"wins":31,"cash":1260,"best":4270,"rep":2619}'
  const old = new Map([
    ['yerevan.afterdark.arcade.v2', cash],
    ['afterdark.arcade.v1', 'keep'],
  ])
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => old.get(k),
      setItem: (k: string, v: string) => old.set(k, v),
    },
  })
  try {
    assert.equal(readPeriod(), false)
    savePeriod(true)
    assert.equal(readPeriod(), true)
    const mission = new MissionManager(new Physics())
    mission.start(0)
    mission.action()
    assert.equal(mission.book.wins, 31)
    assert.equal(mission.book.cash, 1260)
    savePeriod(false)
    assert.equal(readPeriod(), false)
    assert.equal(mission.stage, 1)
    assert.equal(old.size, 3)
    assert.equal(old.get('yerevan.afterdark.arcade.v2'), cash)
    assert.equal(old.get('afterdark.arcade.v1'), 'keep')
    old.set(periodKey, 'invalid')
    assert.equal(readPeriod(), false)
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage')
  }
  assert.doesNotThrow(() => savePeriod(true))
  assert.equal(readPeriod(), false)
})
test('Daylight swaps Three materials in newly streamed pages; lamps off, markers and night materials preserved', () => {
  const m = new SunlitMaterials(),
    a = new T.Group(),
    b = new T.Group(),
    beacon = new T.Group()
  beacon.userData.signal = true
  const lamp = new T.MeshStandardMaterial({ color: 0xffaa55, emissive: 0xffaa55, emissiveIntensity: 4 })
  lamp.userData.power = 4
  const lightCone = new T.MeshBasicMaterial()
  lightCone.userData.fx = 2
  const facade = new T.MeshStandardMaterial({ emissiveIntensity: 2 })
  facade.userData.skin = 'retail'
  const g = new T.BoxGeometry()
  const cap = new T.Mesh(g, lamp),
    floor = new T.Mesh(g, lightCone),
    marker = new T.Mesh(g, lamp),
    front = new T.Mesh(g, facade)
  a.add(cap, floor)
  b.add(beacon)
  beacon.add(marker)
  m.apply(a, b, true)
  const first = cap.material
  assert.equal(cap.material.emissiveIntensity, 0)
  assert.equal(marker.material, lamp)
  assert.equal(floor.material.visible, false)
  a.add(front)
  m.apply(a, b, true)
  assert.equal(front.castShadow, true)
  assert.equal(cap.material, first)
  m.apply(a, b, false)
  assert.equal(front.castShadow, false)
  assert.equal(front.material, facade)
  assert.equal(cap.material, lamp)
  assert.equal(lamp.emissiveIntensity, 4)
  assert.equal(floor.material, lightCone)
  assert.ok(floor.material.visible)
  const sky = daylightSky()
  assert.ok(sky.material.fragmentShader.includes('normalize(viewRay)'))
  assert.equal(sky.material.depthWrite, false)
})
test('Actual WASM sunlight: gradient sky, dry roads, cast shadow in the direction opposite the sun, then night again', async () => {
  const { instance } = await WebAssembly.instantiate(
    readFileSync(new URL('../src/scene/draw.wasm', import.meta.url)),
  )
  const { memory, heap, draw } = instance.exports as {
    memory: WebAssembly.Memory
    heap: () => number
    draw: (...v: number[]) => number
  }
  memory.grow(4)
  const f = new Float32Array(memory.buffer),
    u = new Uint32Array(memory.buffer)
  const pixels = heap() / 4,
    cam = pixels + 64 * 64 * 3,
    cmd = cam + 16,
    geo = cmd + 48,
    tex = geo + 32
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  f.set(I, cam)
  u.set([3, 1], geo)
  f.set([-1, -1, 0, 0, 0, 1, -1, 0, 1, 0, 0, 1, 0, 0.5, 1], geo + 2)
  u.set([0, 1, 2], geo + 17)
  f[geo + 20] = 1
  for (let i = 0; i < 2; i++) {
    const c = cmd + i * 24
    f[c] = geo * 4
    f[c + 5] = 3
    f[c + 7] = 80
    f.set(I, c + 8)
    f[c + 20] = i * 1.44
    f[c + 21] = -1.5 + i * 2
    f[c + 22] = -4 + 0.84 * i
  }
  f[cmd + 1] = tex * 4
  f[cmd + 3] = -1
  u.set([1, 1, 0x18909090], tex)
  function paint(day: number, fixed = 0, revision = 0) {
    draw(pixels * 4, 64, 64, 40, cam * 4, cmd * 4, 2, 0, 0, day, fixed, revision)
    return u[pixels + 48 * 64 + 32] & 255
  }
  const night = paint(0)
  const lit = paint(1)
  assert.ok(((u[pixels] >> 16) & 255) > 200)
  assert.notEqual(u[pixels] & 255, u[pixels + 30 * 64] & 255)
  u[tex + 2] = 0xef909090
  assert.equal(paint(1), lit, 'Dry surface unchanged by the night gloss mask')
  f[cmd + 24 + 11] = 1
  assert.ok(lit - paint(1) > 35, 'Receiver darkens when exactly aligned with caster')
  const shaded = paint(1, 2, 1)
  assert.equal(shaded, paint(1, 2, 1))
  // A new page reusing the same number of draw commands moves the caster.
  f[cmd + 24 + 20] += 12
  assert.equal(paint(1, 2, 2), lit)
  f[cmd + 24 + 20] -= 12
  assert.equal(paint(1, 1, 3), shaded)
  f[cmd + 24 + 20] += 12
  assert.equal(paint(1, 1, 3), lit, 'moving vehicle updates even in a cached neighbourhood')
  f[cmd + 24 + 20] -= 12
  u[tex + 2] = 0x18909090
  assert.equal(paint(0), night)
})
