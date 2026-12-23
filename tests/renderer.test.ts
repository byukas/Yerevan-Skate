import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
test('Actual WASM renderer: perspective, orientation, Z buffer, bloom and culling', async () => {
  const { instance } = await WebAssembly.instantiate(
    readFileSync(new URL('../src/scene/draw.wasm', import.meta.url)),
  )
  const { memory, heap, draw } = instance.exports as {
    memory: WebAssembly.Memory
    heap: () => number
    draw: (...argv: number[]) => number
  }
  memory.grow(4)
  const f = new Float32Array(memory.buffer),
    u = new Uint32Array(memory.buffer)
  const pixels = heap() / 4,
    cam = pixels + 64 * 64 * 3,
    cmd = cam + 16,
    geom = cmd + 48
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  f.set(I, cam)
  u.set([3, 1], geom)
  f.set([-0.7, -0.7, 0, 0, 0, 0.7, -0.7, 0, 1, 0, 0, 0.7, 0, 0.5, 1], geom + 2)
  u.set([0, 1, 2], geom + 17)
  f[geom + 20] = 1
  for (let k = 0; k < 2; k++) {
    const c = cmd + k * 24
    f[c] = geom * 4
    u[c + 2] = k ? 0xff1000 : 0x1066fa
    f[c + 5] = 1
    f[c + 7] = 100
    f.set(I, c + 8)
    f[c + 8 + 14] = -2 - k
  }
  const render = (n: number) => draw(pixels * 4, 64, 64, 45, cam * 4, cmd * 4, n, 1)
  const i = pixels + 32 * 64 + 32
  assert.equal(render(2), 2)
  assert.equal(u[i] & 255, 250)
  f[cmd + 8 + 14] = 2
  assert.equal(render(2), 1)
  assert.equal((u[i] >> 16) & 255, 255)
  f[cmd + 24 + 8 + 14] = 2
  assert.equal(render(2), 0)
  assert.ok((u[i] & 255) < 80)
})

test('The help panel and all controls have unique IDs; inline icons reference local symbols', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), (m) => m[1])
  assert.equal(new Set(ids).size, ids.length)
  assert.match(html, /<div id="help" hidden>/)
  for (const [, icon] of html.matchAll(/<use href="#([^"]+)"/g)) assert.ok(ids.includes(icon))
})

test('Wet street: the actual WASM reflection follows objects and changes with roughness', async () => {
  const { instance } = await WebAssembly.instantiate(
    readFileSync(new URL('../src/scene/draw.wasm', import.meta.url)),
  )
  const { memory, heap, draw } = instance.exports as {
    memory: WebAssembly.Memory
    heap: () => number
    draw: (...a: number[]) => number
  }
  memory.grow(3)
  const f = new Float32Array(memory.buffer),
    u = new Uint32Array(memory.buffer)
  const start = heap() / 4,
    cam = start + 64 * 64 * 3,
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
    f[c + 22] = -4
  }
  u[cmd + 2] = 0x0000ff
  f[cmd + 21] = 1.5
  const road = cmd + 24
  f[road + 1] = tex * 4
  f[road + 3] = -1
  f[road + 21] = -1.5
  f[road + 8] = f[road + 13] = 2
  u.set([1, 1, 0x0c191919], tex)
  const reflected = () => {
    draw(start * 4, 64, 64, 40, cam * 4, cmd * 4, 2, 0)
    return u[start + 48 * 64 + 32] & 255
  }
  const clear = reflected()
  u[tex + 2] = 0xf7191919
  const rough = reflected()
  f[cmd + 20] = 60
  const empty = reflected()
  assert.ok(clear > rough && rough > empty + 35, 'One red object must reflect most on smooth paving')
})
test('Mirrored WebGL pass patches just the wet surface, with resolution and roughness', async () => {
  const T = await import('three'),
    { WetPass } = await import('../src/scene/WetPass')
  const fixed = new T.Group(),
    mov = new T.Group(),
    road = new T.MeshStandardMaterial()
  road.userData.wet = -1
  fixed.add(new T.Mesh(new T.PlaneGeometry(), road))
  const p = new WetPass(fixed, mov)
  p.resize(800, 480, 2)
  const shader = { uniforms: {}, fragmentShader: T.ShaderLib.standard.fragmentShader } as any
  road.onBeforeCompile(shader, {} as T.WebGLRenderer)
  assert.match(shader.fragmentShader, /texture2D\(rainImage/)
  assert.match(shader.fragmentShader, /roughnessFactor/)
  assert.deepEqual(shader.uniforms.rainSize.value.toArray(), [800, 480])
})
test('Sidewalk crowd batches the cast, animates it, along nearby real pedestrian paths', async () => {
  const T = await import('three'),
    { Neighbours } = await import('../src/world/Neighbours')
  const old = globalThis.document
  // Only the procedural blob shadow needs this small offscreen canvas stand-in.
  ;(globalThis as any).document = {
    createElement: () => ({
      getContext: () => ({
        canvas: {},
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      }),
    }),
  }
  try {
    const root = new T.Group(),
      cam = new T.PerspectiveCamera(),
      m = new Neighbours(root)
    const { initMap, animateTraffic, start, surfaceY } = await import('../src/world/Kentron')
    initMap(JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8')))
    animateTraffic(1)
    cam.position.set(start.x, surfaceY(start.x, start.z) + 4, start.z)
    cam.updateMatrixWorld()
    m.tick(1, cam)
    const matrix = new T.Matrix4(),
      rows = root.children as T.InstancedMesh[]
    const total = rows.reduce((n, r) => n + r.count, 0)
    assert.ok(total > 100 && rows.length < 70)
    const before = rows[0].instanceMatrix.array.slice()
    for (const row of rows)
      for (let i = 0; i < row.count; i++) {
        row.getMatrixAt(i, matrix)
        assert.ok(Math.hypot(matrix.elements[12] - start.x, matrix.elements[14] - start.z) < 55)
      }
    m.tick(3, cam)
    assert.notDeepEqual(rows[0].instanceMatrix.array, before)
  } finally {
    ;(globalThis as any).document = old
  }
})
