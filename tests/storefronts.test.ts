import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import { initMap, surfaceY } from '../src/world/Kentron'
import { interiorOf, interiors } from '../src/world/Storefronts'
import { shopRoom } from '../src/world/ShopRooms'
import { buildShopIndex, shownAt } from '../src/world/Frontages'
import { installSigns, SignPool, type Plate } from '../src/world/ShopSigns'
import { Batch } from '../src/world/Primitives'
import { TextureFactory } from '../src/world/TextureFactory'
import { SunlitMaterials } from '../src/scene/Daylight'
const snapshot = (name: string) =>
  JSON.parse(gunzipSync(readFileSync(new URL('../public/' + name + '.json.gz', import.meta.url))).toString())
const data = snapshot('places'),
  plan = snapshot('frontages')
initMap(JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8')))
const shops = buildShopIndex(data, plan)

test('Shop interiors follow OSM subcategory on every sign, not palette, address, filter or chain spelling', () => {
  const kinds = new Map(data.places.map((p: string[]) => [p[0], p[4]])) as Map<string, string>
  const counts = new Map<string, number>()
  for (const house of shops.values())
    for (const bay of house.values())
      for (const plate of bay.plates)
        for (const tenant of plate) {
          const k = kinds.get(tenant.id)!
          assert.equal(tenant.interior, interiorOf(k))
          counts.set(k, (counts.get(k) || 0) + 1)
        }
  assert.equal(counts.get('Кафе'), 217)
  assert.equal(counts.get('Магазин кофе'), 6)
  assert.equal(counts.get('Одежда'), 222)
  assert.equal(counts.get('Фрукты и овощи'), 7)
  assert.equal(interiorOf('Пекарня'), 'bakery')
  assert.equal(interiorOf('Кафе'), 'coffee')
  assert.equal(interiorOf('Одежда'), 'clothing')
  assert.equal(interiorOf('Продукты'), 'grocery')
  for (const k of ['Магазин', 'Coffee fruit', 'unknown', 'toString', ''])
    assert.equal(interiorOf(k), 'neutral')
})

const newCanvas = () => {
  const c: any = { width: 32, height: 32 }
  const pix = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
  const pen = new Proxy(
    {
      canvas: c,
      getImageData: (_: number, __: number, w: number, h: number) => pix(w, h),
      createImageData: pix,
      measureText: (s: string) => ({ width: s.length * 32 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    },
    { get: (o: any, k: string) => (k in o ? o[k] : () => {}) },
  )
  c.getContext = () => pen
  return c
}
test('Static split glazing lines up under three neighbours; shared coffee/fruit and fruit/bank glass changes in sync, day and night', () => {
  const orig = globalThis.document
  ;(globalThis as any).document = { createElement: newCanvas }
  try {
    const tx = new TextureFactory()
    const atlas = new Set([...tx.shops, ...interiors.flatMap((k) => [tx.window(k, 0), tx.window(k, 1)])])
    let area = 0
    for (const mat of atlas) area += mat.map!.image.width * mat.map!.image.height
    assert.ok(area <= 8 * 1024 * 256 + 1024 * 256 + 512 * 256, 'stay within 2.3 shop+market atlas area')
    assert.ok(tx.shops.every((m) => m.userData.interior === 'neutral'))
    const mount = (house: string, key: string, w: number) => {
      const bay = shops.get(house)!.get(key)!
      const wall = new Batch(surfaceY),
        mounts: Plate[] = []
      installSigns(new Batch(surfaceY), mounts, bay, 0, 0, 0, w, 13, false, { wall, tx })
      return { front: mounts.filter((q) => !q.blade), wall }
    }
    const { front, wall } = mount('w133144305', '66:0', 15.6)
    assert.deepEqual(
      front.map((v) => v.tenants[0].name),
      ['Armos', 'Burger King', 'DOC'],
    )
    const rows = [...wall.buckets.values()]
      .flatMap((b) => b.ps.map((matrix) => ({ matrix, kind: b.m.userData.interior })))
      .sort((a, b) => a.matrix.elements[12] - b.matrix.elements[12])
    assert.deepEqual(
      rows.map((v) => v.kind),
      ['shoes', 'counter', 'coffee'],
    )
    rows.forEach((row, i) => {
      const e = row.matrix.elements,
        sign = front[i].matrix.elements
      assert.ok(Math.abs(e[12] - sign[12]) < 0.12)
      assert.ok(e[13] < sign[13] && e[14] < sign[14])
    })
    const group = new T.Group(),
      pool = new SignPool(group),
      cam = new T.PerspectiveCamera(60, 1.5, 0.1, 150)
    cam.position.set(0, surfaceY(0, 0) + 2, 9)
    cam.lookAt(0, cam.position.y, 0)
    cam.updateMatrixWorld()
    for (const [house, key, expected] of [
      ['w1252633288', '3:0', ['coffee', 'produce']],
      ['w33169074', '2:0', ['produce', 'reception']],
    ] as const) {
      const { front } = mount(house, key, 14.3)
      const item = front.find((it) => it.tenants.length > 1)!
      assert.ok(item.changing)
      pool.show([item])
      let previous: T.Object3D | undefined
      for (const [i, day] of [
        [0, false],
        [0, true],
        [1, true],
        [1, false],
        [2, false],
      ] as const) {
        const tenant = shownAt(item.tenants, i * 6)
        pool.update(cam, i * 6, day)
        const plaque = group.children[0].children.find((o) => o.visible)!
        const glass = plaque.children.find((o) => o.visible) as T.Mesh<
          T.BufferGeometry,
          T.MeshStandardMaterial
        >
        assert.ok(glass)
        assert.equal(plaque.userData.osmId, tenant.id)
        assert.equal(glass.userData.osmId, tenant.id)
        assert.equal(glass.material.userData.interior, expected[i % 2])
        assert.equal(glass.geometry, shopRoom(tenant.interior, 14.3 / front.length >= 10.7))
        assert.equal(glass.material.emissiveIntensity, day ? 0.08 : 1.18)
        if (previous) assert.equal(glass, previous)
        previous = glass
      }
      pool.show([front.find((p) => p.tenants.length === 1) || mount('w133144305', '66:0', 15.6).front[0]])
      pool.update(cam, 0)
      assert.ok(group.children[0].children.every((p) => !p.visible || !p.children.some((o) => o.visible)))
    }
    const sun = new SunlitMaterials(),
      g = new T.Group()
    g.add(new T.Mesh(new T.PlaneGeometry(), tx.window('coffee', 0)))
    for (const day of [true, false]) {
      sun.apply(g, group, day)
      const m = (g.children[0] as T.Mesh).material as T.MeshStandardMaterial
      assert.equal(m.userData.interior, 'coffee')
      assert.equal(m.map, tx.window('coffee', 0).map)
    }
  } finally {
    ;(globalThis as any).document = orig
  }
})
