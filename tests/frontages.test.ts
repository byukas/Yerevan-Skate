import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import { buildShopIndex, shownAt } from '../src/world/Frontages'
import { initMap, blocks, wallContact, start, surfaceY } from '../src/world/Kentron'
import { installSigns, SignPool, capacity, lettering, type Plate } from '../src/world/ShopSigns'
import { Batch } from '../src/world/Primitives'
import { quests } from '../src/missions/MissionManager'

const read = (name: string) => readFileSync(new URL('../' + name, import.meta.url))
const data = JSON.parse(gunzipSync(read('public/places.json.gz')).toString())
const plan = JSON.parse(gunzipSync(read('public/frontages.json.gz')).toString())
const scene = JSON.parse(read('public/kentron.json').toString())
initMap(scene)
const shops = buildShopIndex(data, plan)

test('Every plate carries its OSM name or one of three verified labels, on the matched host exterior, never inside another courtyard', () => {
  const rows = new Map(data.places.map((r: any[]) => [r[0], r]))
  const verified = new Map([
    ['n10797057898', 'LAN'],
    ['n9634089054', 'BORK'],
    ['r2983284', 'Հայաստանի ազգային պատկերասրահ'],
  ])
  const lookup = new Map(blocks.map((h) => [h.id, h]))
  assert.throws(() => buildShopIndex(data, { ...plan, timestamp: 'other' }))
  const ids = new Set<string>()
  let total = 0,
    shared = 0,
    windows = 0,
    names = 0
  for (const [id, shop] of shops) {
    const h = lookup.get(id)!
    assert.ok(h)
    for (const [key, b] of shop) {
      const [j, k] = key.split(':').map(Number)
      const loop = h.rings[0]
      const a = loop[j],
        p = loop[(j + 1) % loop.length]
      const l = Math.hypot(p[0] - a[0], p[1] - a[1])
      assert.ok(l >= 3.6 && k < Math.max(1, Math.round(l / 15)))
      windows++
      for (const plate of b.plates) {
        total++
        if (plate.length > 1) shared++
        const seen = new Set(Array.from({ length: plate.length }, (_, i) => shownAt(plate, i * 6).id))
        assert.equal(seen.size, plate.length)
        for (const tenant of plate) {
          const row = rows.get(tenant.id) as any[]
          assert.ok(row)
          assert.equal(tenant.name, verified.get(tenant.id) || row[5] || row[6] || row[7] || row[8])
          if (row[11] === 'building') assert.equal(id, row[12])
          assert.ok(wallContact(row[1], row[2], h, 0.075), id + ' / ' + tenant.name)
          assert.ok(!ids.has(tenant.id))
          ids.add(tenant.id)
          names++
        }
      }
    }
  }
  assert.equal(names, 2757)
  assert.equal(data.places.length - names, 380)
  assert.equal(shops.size, 1219)
  assert.equal(windows, 2213)
  assert.equal(total, 2648)
  assert.equal(shared, 106)
  assert.equal(plan.stats.names, names)
  assert.equal(plan.stats.plates, total)
  assert.ok(!ids.has('w84790699'), 'the sculpture park must not be painted on a house')
  for (const [house, venue] of [
    ['w33230616', 'n4239021713'],
    ['w217848033', 'n9688117708'],
    ['r2983284', 'n1436858079'],
    ['w133144305', 'n11132567694'],
  ]) {
    assert.ok([...shops.get(house)!.values()].some((s) => s.plates.flat().some((t) => t.id === venue)))
  }
})

test('Shop labels preserve Armenian, Russian and Latin characters and cannot be generic atlas text', () => {
  for (const t of ['Սոֆիտե', 'Թամանյանի փողոց', 'Фрукты', 'Melrose Avenue', 'Կասկադ Շոկոլատերիա', 'Սալի']) {
    for (const aspect of [2, 5, 10]) assert.equal(lettering(t, aspect).join(' '), t)
  }
  const txt =
    read('src/world/TextureFactory.ts').toString() + read('src/missions/MissionManager.ts').toString()
  assert.doesNotMatch(
    txt,
    /Night Owl|E A S T   2 4|B-SIDE|SLICE    PIZZA|MOTEL  MOON|NIGHT BLEND|IN STORE|Uptown|Downtown/i,
  )
})

const calls: string[] = []
function mockCanvas() {
  const canvas: any = { width: 32, height: 32 }
  const pix = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
  const c = new Proxy(
    {
      canvas,
      getImageData: (_: number, __: number, w: number, h: number) => pix(w, h),
      createImageData: pix,
      measureText: (s: string) => ({ width: s.length * 37 }),
      fillText: (s: string) => calls.push(s),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    },
    { get: (o: any, k: string) => (k in o ? o[k] : () => {}) },
  )
  canvas.getContext = () => c
  return canvas
}
test('Three.js plates face away from the wall, hide on the back, beyond range and behind the camera, reuse their slots', () => {
  const old = globalThis.document
  ;(globalThis as any).document = { createElement: mockCanvas }
  try {
    const g = new T.Group(),
      cam = new T.PerspectiveCamera(62, 1.5, 0.1, 200)
    const pool = new SignPool(g)
    const layer = g.children[0]
    assert.equal(layer.children.length, capacity)
    const panels: Plate[] = []
    const bay = shops.get('w33230616')!.get('4:1')!
    installSigns(new Batch(surfaceY), panels, bay, 0, 0, 0, 15, 12, false)
    const front = panels.filter((v) => !v.blade),
      blade = panels.filter((v) => v.blade)
    assert.equal(front.length, 2)
    assert.equal(blade.length, 2)
    assert.ok(blade[0].matrix.elements[8] * blade[1].matrix.elements[8] < 0)
    assert.ok(front.every((v) => v.matrix.elements[14] > 0.25 && v.matrix.elements[14] < 0.32))
    pool.show(front)
    const paint = (z: number, aim: number) => {
      cam.position.set(0, surfaceY(0, 0) + 3.8, z)
      cam.lookAt(0, cam.position.y, aim)
      cam.updateMatrixWorld()
      pool.update(cam, 0)
      return layer.children.filter((p) => p.visible).map((p) => p.name)
    }
    assert.deepEqual(paint(12, 0), ['Սոֆիտե', 'Cascade Chocolateria'])
    assert.ok(calls.includes('Սոֆիտե'))
    const n = calls.length
    assert.equal(paint(13, 0).length, 2)
    assert.equal(calls.length, n, 'no repaint on normal movement')
    assert.deepEqual(paint(-13, 0), [])
    assert.deepEqual(paint(16, 32), [])
    assert.deepEqual(paint(82, 0), [])
    const first = front[0]
    pool.show(
      Array.from({ length: capacity + 14 }, (_, i) => ({
        ...first,
        tenants: [{ ...first.tenants[0], name: 'shop-' + i }],
      })),
    )
    assert.equal(paint(15, 0).length, capacity)
    assert.equal(layer.children.length, capacity)
    pool.show([])
    assert.deepEqual(paint(15, 0), [])
  } finally {
    ;(globalThis as any).document = old
  }
})

test('The production CityBuilder streams real labels for Tamanyan, Northern and Republic; stale names disappear after mission switches', async () => {
  const old = globalThis.document
  ;(globalThis as any).document = { createElement: mockCanvas }
  try {
    const { CityBuilder } = await import('../src/world/CityBuilder')
    const city = new CityBuilder(shops),
      cam = new T.PerspectiveCamera(61, 1.46, 0.106, 210)
    const g = city.moving.getObjectByName('OSM • вывески')!
    const here = (x: number, z: number, tx: number, tz: number) => {
      cam.position.set(x, surfaceY(x, z) + 2.1, z)
      cam.lookAt(tx, surfaceY(tx, tz) + 2, tz)
      cam.updateMatrixWorld()
      city.animate(0, cam, false)
      const active = g.children.filter((m) => m.visible)
      assert.ok(active.length <= capacity)
      assert.ok(
        active.every(
          (p) => (p as T.Mesh).material.map.userData.lettering && p.matrix.elements[13] > surfaceY(x, z),
        ),
      )
      return active.map((p) => p.name)
    }
    let a = here(start.x, -505, 94, -520)
    assert.ok(a.includes('Melrose Avenue') && a.includes('Սոֆիտե'), JSON.stringify(a))
    const b = here(49, 310, 54, 281)
    assert.ok(b.includes('Armos') && !b.includes('Melrose Avenue'), JSON.stringify(b))
    const c = here(-33, 637, -10, 604)
    assert.ok(c.includes('Հայաստանի պատմության թանգարան') && !c.includes('Armos'), JSON.stringify(c))
    for (const q of quests) here(q.x, q.z, q.x, q.z - 12)
    assert.deepEqual(here(start.x, -505, 94, -520), a)
  } finally {
    ;(globalThis as any).document = old
  }
})

test('Production WASM: 2x type uses actual depth, not a floating label behind an occluder, and does not modify the scene or readback guards', async () => {
  const { instance } = await WebAssembly.instantiate(read('src/scene/draw.wasm'))
  const { memory, draw, detail, heap } = instance.exports as any
  memory.grow(4)
  const n = new Uint32Array(memory.buffer),
    f = new Float32Array(memory.buffer)
  const pixels = heap() / 4,
    cam = pixels + 64 * 64 * 6 + 1,
    cmd = cam + 16,
    geo = cmd + 48,
    tex = geo + 32
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  f.set(identity, cam)
  n.set([3, 1], geo)
  f.set([-0.7, -0.7, 0, 0, 0, 0.7, -0.7, 0, 1, 0, 0, 0.7, 0, 0.5, 1], geo + 2)
  n.set([0, 1, 2], geo + 17)
  f[geo + 20] = 1
  for (let k = 0; k < 2; k++) {
    const b = cmd + 24 * k
    f[b] = geo * 4
    f[b + 5] = 1
    f[b + 7] = 90
    f.set(identity, b + 8)
    f[b + 22] = -2 - k
  }
  n[cmd + 2] = 0xff1a12
  f[cmd + 25] = tex * 4
  f[cmd + 24 + 11] = -1
  n.set([4, 4, ...Array(16).fill(0xff0809f1)], tex)
  n[cam - 1] = 0x1234abcd
  for (const day of [0, 1]) {
    for (const hidden of [true, false]) {
      f[cmd + 20] = hidden ? 0 : 9
      draw(4 * pixels, 64, 64, 43, 4 * cam, 4 * cmd, 2, 0, 0, day, 1, 0)
      const base = n.slice(pixels, pixels + 2 * 64 * 64)
      detail(4 * pixels, 4 * cmd, 1, 2)
      assert.equal(n[cam - 1], 0x1234abcd)
      assert.deepEqual(n.subarray(pixels, pixels + 2 * 64 * 64), base)
      const center = n[pixels + 2 * 64 * 64 + 64 * 128 + 64]
      assert.equal((center & 255) > 120, !hidden)
      assert.equal(((center >> 16) & 255) > 120, hidden)
    }
  }
})
