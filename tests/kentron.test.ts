import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  initMap,
  blocks,
  atlas,
  blocked,
  surfaceY,
  start,
  finish,
  streetAt,
  park,
  wallContact,
  animateTraffic,
  regions,
  idx,
  fleet,
} from '../src/world/Kentron'
import { gates, posters } from '../src/world/Map'
import { south } from '../src/world/South'
import { Physics } from '../src/player/Physics'
import { MissionManager, quests } from '../src/missions/MissionManager'
import * as T from 'three'
initMap(JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8')))
test('Every original metre tile, landmark, route, tree and active DEM sample is represented', () => {
  assert.equal(blocks.length, 12227)
  assert.equal(atlas.roads.length, 10332)
  assert.equal(atlas.trees.length, 7737)
  assert.equal(atlas.cars.length, 813) // Reconnected, directed traffic chains; previously 318 chains including wrong-way copies.
  assert.equal(atlas.walks.length, 2048)
  assert.equal(atlas.dem.columns, 121)
  assert.equal(atlas.dem.rows, 261)
  assert.ok(surfaceY(129, -840) > surfaceY(129, -692) + 9)
  assert.ok(surfaceY(90, -520) > surfaceY(90, 0))
  assert.match(streetAt(start.x, start.z), /Таманяна/)
  assert.match(streetAt(finish.x, finish.z), /Каскад/)
  assert.match(streetAt(park.x, park.z), /Опера/)
  assert.match(streetAt(gates[4].x, gates[4].z), /Северный/)
  assert.match(streetAt(posters[1].x, posters[1].z), /Республики/)
  for (const q of [...quests, ...gates, ...posters, start, finish]) {
    assert.ok(!blocked(q.x, q.z, 1.25), JSON.stringify(q))
  }
  for (const [x, z] of [
    [-1180, -1560],
    [1180, -1560],
    [1180, 1560],
    [-1180, 1560],
    [-1180, 3560],
    [1180, 3560],
  ]) {
    const p = new Physics()
    p.respawn(x, z, 0)
    p.tick(1 / 120)
    assert.ok(Math.hypot(p.x - x, p.z - z) < 38)
  }
  const op = blocks.find((v) => v.id === 'r1267677')!
  assert.ok(op && regions.get(idx(92, -220))!.walls.includes(op))
  const house = blocks.find((b) => b.id === 'w217848033')!
  assert.ok(wallContact(83, -520, house, 0.3))
  assert.ok(!wallContact(93, -520, house, 0.3))
})
test('Projected building collision respects both angled walls and inner courts', () => {
  const b: any = {
    x: 0,
    z: 0,
    w: 16,
    d: 16,
    rings: [
      [
        [0, -8],
        [8, 0],
        [0, 8],
        [-8, 0],
      ],
      [
        [-2, -2],
        [-2, 2],
        [2, 2],
        [2, -2],
      ],
    ],
  }
  assert.ok(!wallContact(0, 0, b, 0.3))
  assert.ok(!wallContact(7, 7, b, 0.3))
  assert.ok(wallContact(4, 3.9, b, 0.3))
})
test('Starting a new arcade save does not read or mutate either predecessor’s keys', () => {
  const old = new Map([
    ['afterdark.arcade.v1', '{"cash":9500}'],
    ['yerevan-skate:courier:v1', '{"cash":117}'],
  ])
  let read: string[] = []
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => {
        read.push(k)
        return old.get(k)
      },
      setItem: (k: string, v: string) => old.set(k, v),
    },
  })
  try {
    const m = new MissionManager(new Physics())
    assert.equal(m.book.cash, 0)
    m.book.wins = 3
    m.book.cash = 340
    m.save()
    const loaded = new MissionManager(new Physics())
    assert.equal(loaded.book.cash, 340)
    assert.equal(loaded.book.wins, 3)
    assert.deepEqual([...new Set(read)], ['yerevan.afterdark.arcade.v2'])
    assert.equal(old.get('afterdark.arcade.v1'), '{"cash":9500}')
    assert.equal(old.get('yerevan-skate:courier:v1'), '{"cash":117}')
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
test('Moving vehicles and parked vehicles maintain visual identity on a street', () => {
  animateTraffic(18, start.x, start.z)
  const near = fleet.filter((v) => v.live && !v.mph).map((v) => [v.x, v.z, v.paint])
  animateTraffic(19, start.x + 1, start.z - 19)
  const retained = fleet.filter((v) => v.live && !v.mph && near.some(([x, z]) => x === v.x && z === v.z))
  assert.ok(retained.length > 0)
  for (const v of retained) assert.equal(near.find(([x, z]) => x === v.x && z === v.z)![2], v.paint)
})
test('Real Three.js scene streams a bounded hot set for missions, courtyards and map edges', async () => {
  // Only texture painting is stubbed. Instantiate all game geometry, batching and camera culling.
  const previous = globalThis.document
  const canvas = () => {
    const c: any = { width: 32, height: 32 }
    const pix = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
    const p = new Proxy(
      {
        canvas: c,
        getImageData: (_: number, __: number, w: number, h: number) => pix(w, h),
        createImageData: pix,
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
      },
      { get: (o: any, k: string) => (k in o ? o[k] : () => {}) },
    )
    c.getContext = () => p
    return c
  }
  ;(globalThis as any).document = { createElement: canvas }
  try {
    const { CityBuilder } = await import('../src/world/CityBuilder')
    const city = new CityBuilder(),
      cam = new T.PerspectiveCamera()
    let max = 0,
      min = Infinity
    const pts = [start, finish, ...quests, ...gates, ...posters, ...Object.values(south)]
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 13; j++) pts.push({ x: i * 400 - 1000, z: j * 400 - 1400 })
    for (const { x, z } of pts) {
      cam.position.set(x, surfaceY(x, z) + 2, z)
      cam.updateMatrixWorld()
      animateTraffic(4, x, z)
      city.animate(4, cam)
      let n = 0,
        tile = 0
      for (const o of city.fixed.children as T.InstancedMesh[]) {
        if (!o.visible) continue
        assert.ok(o.count <= o.instanceMatrix.count)
        assert.ok(o.geometry.attributes.position.count <= 192)
        assert.ok(o.instanceMatrix.array.subarray(0, o.count * 16).every(Number.isFinite))
        n += o.count
        if (o.material === city.tex.concrete) tile += o.count
      }
      max = Math.max(n, max)
      min = Math.min(n, min)
      assert.ok(tile > 175, 'terrain under all loaded cameras: ' + tile)
      assert.ok(n < 28201)
    }
    console.log('Displayed static instances', min, max, 'camera samples', pts.length)
  } finally {
    ;(globalThis as any).document = previous
  }
})
