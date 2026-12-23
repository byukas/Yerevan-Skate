import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import { backdrop, casing, cascadeVenue, loadPhotoFronts, portraitFor } from '../src/world/CascadePilot'
import { blocks, initMap, surfaceY } from '../src/world/Kentron'
import { buildShopIndex, shownAt } from '../src/world/Frontages'
import { installSigns, SignPool, type Plate } from '../src/world/ShopSigns'
import { Batch } from '../src/world/Primitives'
import { portraitTrim } from '../src/world/ShopGlass'
import { interiors } from '../src/world/Storefronts'
import type { TextureFactory } from '../src/world/TextureFactory'

const read = (url: string) => readFileSync(new URL('../public/' + url, import.meta.url))
const snapshot = (k: string) => JSON.parse(gunzipSync(read(k + '.json.gz')).toString())
initMap(JSON.parse(read('kentron.json').toString()))
const shops = buildShopIndex(snapshot('places'), snapshot('frontages'))
const ids = new Map(blocks.map((b) => [b.id, b]))
const canvas = () => {
  const out: any = {}
  const c = new Proxy(
    {
      canvas: out,
      measureText: (v: string) => ({ width: v.length * 35 }),
      createLinearGradient: () => ({ addColorStop() {} }),
    },
    { get: (o: any, k: string) => o[k] ?? (() => {}) },
  )
  out.getContext = () => c
  return out
}

test('All photos stay 98 cm behind sealed apertures, for 2648 signs including 106 live rotations', async () => {
  const oldDocument = globalThis.document,
    oldImage = globalThis.Image
  const paths = new Set<string>()
  let active = 0,
    peak = 0,
    requests = 0
  ;(globalThis as any).document = { createElement: canvas }
  ;(globalThis as any).Image = class {
    src = ''
    async decode() {
      requests++
      const src = this.src
      const file = read(src.slice(1))
      assert.equal(file.subarray(8, 12).toString(), 'WEBP')
      paths.add(src)
      peak = Math.max(peak, ++active)
      await Promise.resolve()
      active--
    }
  }
  try {
    await Promise.all([loadPhotoFronts(), loadPhotoFronts()])
    assert.equal(paths.size, 25)
    assert.equal(requests, 25)
    assert.equal(peak, 4)
    assert.ok([...interiors].every((k) => paths.has('/interiors/' + k + '.webp')))
    const a = new T.MeshStandardMaterial()
    const tx = {
      bronze: a,
      shopGlass: a,
      window: (key: string) => {
        assert.equal(key, 'neutral')
        return a
      },
    } as unknown as TextureFactory
    const used = new Set<T.MeshStandardMaterial>(),
      meshes = new Set<T.BufferGeometry>()
    const group = new T.Group(),
      pool = new SignPool(group)
    const camera = new T.PerspectiveCamera(65, 1.6, 0.1, 110)
    camera.position.set(0, surfaceY(0, 0) + 2, 12)
    camera.lookAt(0, camera.position.y, 0)
    camera.updateMatrixWorld()
    let names = 0,
      shared = 0,
      total = 0,
      neutral = 0,
      wide = 0
    for (const [id, house] of shops)
      for (const [key, bay] of house) {
        const loop = ids.get(id)!.rings[0]
        const j = Number(key.split(':')[0])
        const [x, z] = loop[j],
          [X, Z] = loop[(j + 1) % loop.length]
        const length = Math.hypot(X - x, Z - z)
        const span = length / Math.max(1, Math.round(length / 15))
        const width = span / bay.plates.length
        const close = new Batch(surfaceY),
          wall = new Batch(surfaceY),
          list: Plate[] = []
        installSigns(new Batch(surfaceY), list, bay, 0, 0, 0, span, 12, false, { tx, wall, close })
        const items = list.filter((p) => !p.blade)
        assert.equal(items.length, bay.plates.length)
        assert.equal(close.count, items.length * 2)
        assert.equal(wall.count, items.length * 2)
        const pictures = [...wall.buckets.values()]
          .filter((r) => r.m.userData.photo)
          .flatMap((r) => r.ps.map((m) => ({ m, material: r.m, geo: r.geo })))
          .sort((u, v) => u.m.elements[12] - v.m.elements[12])
        assert.equal(pictures.length, items.length)
        for (const [i, item] of items.entries()) {
          const { m, material, geo } = pictures[i],
            pos = geo.getAttribute('position'),
            uv = geo.getAttribute('uv')
          const center = (i - (items.length - 1) * 0.5) * width
          meshes.add(geo)
          total++
          if (width >= 10.7) wide++
          assert.equal(pos.count, width >= 10.7 ? 8 : 4)
          for (let k = 0; k < pos.count; k++) {
            assert.ok(Math.abs(pos.getZ(k) + 0.98) < 1e-6)
            assert.ok(Math.abs(pos.getX(k) * m.elements[0] + m.elements[12] - center) < width * 0.5)
            assert.ok(pos.getY(k) >= 0.5 - 199 / 224 - 1e-6 && pos.getY(k) <= 0.5 - 70 / 224 + 1e-6)
            for (const v of [uv.getX(k), uv.getY(k)]) assert.ok(v >= 0 && v <= 1)
          }
          for (const t of item.tenants) {
            const art = portraitFor(t)!
            assert.equal(art.userData.interior, t.interior)
            assert.equal(art.userData.photo === cascadeVenue, t.id === cascadeVenue)
            used.add(art)
            names++
            if (t.interior === 'neutral') neutral++
          }
          if (item.tenants.length === 1) {
            assert.equal(material, portraitFor(item.tenants[0]))
            continue
          }
          shared++
          assert.ok(item.changing)
          assert.equal(material.userData.photo, 'neutral')
          assert.ok(Math.abs(m.elements[14] + 0.006 + 0.013) < 1e-6)
          pool.show([item])
          for (let i = 0; i <= item.tenants.length; i++)
            for (const day of [false, true]) {
              const t = i * 6
              pool.update(camera, t, day)
              const tenant = shownAt(item.tenants, t)
              const sign = group.children[0].children.find((o) => o.visible)!
              const pane = sign.children.find((o) => o.visible) as T.Mesh<
                T.BufferGeometry,
                T.MeshStandardMaterial
              >
              assert.equal(sign.userData.osmId, tenant.id)
              assert.equal(pane.userData.osmId, tenant.id)
              assert.equal(pane.geometry, geo)
              assert.equal(pane.material.map, portraitFor(tenant)!.map)
              assert.equal(pane.material.emissiveIntensity, day ? 0.08 : 0.83)
            }
        }
      }
    assert.deepEqual([names, total, shared, neutral], [2757, 2648, 106, 750])
    assert.ok(wide > 500 && used.size === 25 && meshes.size <= 32)
    let pixels = 0
    for (const m of used) {
      const { width, height } = m.map!.image
      pixels += width * height
      assert.equal(m.emissiveMap, m.map)
    }
    assert.ok(pixels < 4500000)
  } finally {
    globalThis.document = oldDocument
    globalThis.Image = oldImage
  }
})

test('Long oblique rays from either neighbour hit opaque returns before the photo; frame, shade and glass stay forward', () => {
  for (const w of [3.4, 5.2, 7.68656, 10.7, 14.2, 22.49]) {
    const wide = w >= 10.7
    const shell = new T.Mesh(casing),
      picture = new T.Mesh(backdrop(w + 0.014, 4.88))
    for (const m of [shell, picture]) {
      m.scale.set(w + 0.014, 4.88, 1)
      m.updateMatrixWorld()
    }
    const cast = (ox: number, oy: number, x: number, y: number) => {
      const o = new T.Vector3(ox, oy, 3)
      return new T.Raycaster(o, new T.Vector3(x, y, 0).sub(o).normalize()).intersectObjects(
        [shell, picture],
        false,
      )[0]?.object
    }
    assert.equal(cast(0.2, 0, 0.2, 0), picture)
    for (const sign of [-1, 1])
      for (const slope of [0.05, 0.3, 0.8, 1.4, 3, 5]) {
        const x = sign * (w / 2 + 0.001)
        for (const y of [-1.2, -0.1, 0.4]) assert.notEqual(cast(x + sign * 3 * slope, y, x, y), picture)
        const top = 4.88 * (0.5 - 70 / 224) + 0.002,
          bottom = 4.88 * (0.5 - 199 / 224) - 0.002
        assert.notEqual(cast(0.1, top + 3 * slope, 0.1, top), picture)
        assert.notEqual(cast(0.1, bottom - 3 * slope, 0.1, bottom), picture)
      }
    for (const geo of [portraitTrim[Number(wide)].frame, portraitTrim[Number(wide)].glass]) {
      const p = geo.getAttribute('position')
      assert.ok(p.count <= 192)
      for (let i = 0; i < p.count; i++) assert.ok(p.getZ(i) > -0.98)
    }
  }
})
