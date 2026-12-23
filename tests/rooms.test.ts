import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { interiors } from '../src/world/Storefronts'
import { fitting, shopRoom } from '../src/world/ShopRooms'
import { trim } from '../src/world/ShopGlass'
import { surrounds, condenser } from '../src/world/Architecture'

test('Six shared shop layouts and facade details stay in the 192-vertex WASM budget and sample only inside their atlas', () => {
  const shapes = new Set<T.BufferGeometry>([
    ...surrounds,
    condenser,
    ...trim.flatMap((t) => [t.frame, t.glass]),
  ])
  const layouts = new Set(interiors.map(fitting))
  assert.equal(layouts.size, 6)
  for (const k of interiors)
    for (const wide of [false, true]) {
      const g = shopRoom(k, wide)
      assert.equal(g, shopRoom(k, wide))
      assert.ok(g.userData.distant.index.count <= 36)
      shapes.add(g)
      shapes.add(g.userData.distant)
    }
  for (const shape of shapes) {
    const p = shape.getAttribute('position'),
      uv = shape.getAttribute('uv'),
      n = shape.getAttribute('normal')
    assert.ok(p.count > 0 && p.count <= 192)
    assert.equal(p.count, uv.count)
    for (let i = 0; i < p.count; i++) {
      assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1)
      assert.ok(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 0.99)
    }
    assert.ok(Array.from(shape.getIndex()!.array).every((i) => i < p.count))
  }
})
test('Foreground rim, products, counters, lamps and back are at different depths; two passing sightlines expose opposite side walls', () => {
  const g = shopRoom('coffee', false),
    m = new T.Mesh(g)
  m.scale.set(6, 4.88, 1)
  m.updateMatrixWorld()
  const ray = (start: T.Vector3, look: T.Vector3) =>
    new T.Raycaster(start, look.sub(start).normalize()).intersectObject(m)
  const y = 4.88 * (0.5 - 162 / 224)
  const layers = ray(new T.Vector3(0.23, y, 4), new T.Vector3(0.23, y, 0)).map((i) => i.point.z.toFixed(2))
  for (const z of ['-0.24', '-0.39', '-0.64', '-1.92']) assert.ok(layers.includes(z), z)
  for (const dir of [-1, 1]) {
    const side = ray(new T.Vector3(-dir * 6, 0, 3), new T.Vector3(dir * 2, 0, 0))
    assert.ok(side.some((p) => Math.abs(p.point.x - dir * 3) < 1e-4 && p.point.z < -0.1))
  }
  const z = (g: T.BufferGeometry) =>
    new Set(
      Array.from({ length: g.getAttribute('position').count }, (_, i) =>
        g.getAttribute('position').getZ(i).toFixed(2),
      ),
    )
  assert.ok(z(trim[0].frame).has('-0.87'))
  for (const shape of surrounds) assert.ok(z(shape).size >= 4)
  assert.ok(z(shopRoom('restaurant', true)).has('-1.17'))
  assert.ok(z(shopRoom('clothing', false)).has('-0.75'))
  assert.ok(z(shopRoom('produce', false)).has('-1.07'))
})
test('Actual WASM glazing blends with visible stock in both periods, preserves its underlying depth and never draws over a pedestrian', async () => {
  const { instance } = await WebAssembly.instantiate(
    readFileSync(new URL('../src/scene/draw.wasm', import.meta.url)),
  )
  const { memory, heap, draw } = instance.exports as {
    memory: WebAssembly.Memory
    heap: () => number
    draw: (...p: number[]) => number
  }
  memory.grow(4)
  const f = new Float32Array(memory.buffer),
    u = new Uint32Array(memory.buffer)
  const pos = heap() / 4,
    cam = pos + 3 * 4096,
    cmd = cam + 16,
    geo = cmd + 3 * 24,
    tex = geo + 22
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  f.set(id, cam)
  u.set([3, 1], geo)
  f.set([-1, -1, 0, 0, 0, 1, -1, 0, 1, 0, 0, 1, 0, 0.5, 1], geo + 2)
  u.set([0, 1, 2], geo + 17)
  f[geo + 20] = 1
  for (let i = 0; i < 3; i++) {
    const a = cmd + i * 24
    f[a] = geo * 4
    f[a + 5] = 1
    f[a + 7] = 20
    f.set(id, a + 8)
    f[a + 22] = -3 + i
    u[a + 2] = i === 0 ? 0x0000d0 : 0x00d000
  }
  const pane = cmd + 24
  u.set([1, 1, 0x80ff0000], tex)
  f[pane + 1] = tex * 4
  f[pane + 3] = 6
  f[pane + 4] = 1
  const center = pos + 64 * 32 + 32
  for (const day of [0, 1]) {
    const paint = (n: number) => {
      draw(pos * 4, 64, 64, 48, cam * 4, cmd * 4, n, 0, 0, day, 0, day)
      return u[center]
    }
    const opaque = paint(1),
      z = f[center + 4096],
      mix = paint(2)
    assert.ok((mix & 255) < (opaque & 255) && (mix & 255) > 45)
    assert.ok(((mix >> 16) & 255) >= 126 && ((mix >> 16) & 255) <= 129)
    assert.equal(f[center + 4096], z)
    const blocked = paint(3)
    assert.ok(((blocked >> 8) & 255) > 140 && ((blocked >> 16) & 255) === 0)
  }
})
