import * as T from 'three'
import { surfaceY } from '../world/Kentron'
import { sheet } from '../world/TextureFactory'
import wasm from './draw.wasm?url'
type API = {
  memory: WebAssembly.Memory
  heap: () => number
  detail: (pixels: number, cmd: number, fixed: number, count: number) => void
  draw: (
    start: number,
    w: number,
    h: number,
    scale: number,
    cam: number,
    batch: number,
    count: number,
    post: number,
    planeMillimeters: number,
    day: number,
    staticCount: number,
    revision: number,
  ) => number
}
const LIMIT = 32000
export class Software {
  staging = 0
  shade = 0
  blit = 0
  private pointer = 0
  private fixed!: T.Group
  private revision = 0
  private staticCount = 0
  private count = 0
  private api!: API
  private f!: Float32Array
  private n!: Uint32Array
  private start = 0
  private cam = 0
  private batch = 0
  width = 0
  height = 0
  fine = false
  private pixels!: ImageData
  private ctx: CanvasRenderingContext2D
  private geo = new Map<T.BufferGeometry, number>()
  private tex = new Map<T.Texture, number>()
  // These signboard textures are mutable. Reuse the same fixed-size WASM
  // allocation across every tenant and every sector, including after day/night.
  private uploaded = new WeakMap<T.Texture, number>()
  private stamp = sheet(224, 48)
  private m = new T.Matrix4()
  private scratch = new T.Matrix4()
  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
  }
  private alloc(size: number) {
    // Byte offsets are carried in the float32 instance stream. Past 64 MiB
    // its granularity is eight bytes. An odd vertex count could misalign the
    // following atlas by one texel, corrupting width/height in the day pass.
    const p = Math.ceil(this.pointer / 8) * 8
    this.pointer = p + size * 4
    if (this.pointer > this.f.byteLength) throw new Error('Scene memory limit exceeded')
    return p
  }
  async boot(fixed: T.Group) {
    const bin = await fetch(wasm).then((r) => r.arrayBuffer())
    this.api = (await WebAssembly.instantiate(bin)).instance.exports as unknown as API
    // Reserve room for the two finite material atlases. Pages are only
    // populated for textures actually encountered in each lighting state.
    this.api.memory.grow(1792)
    this.f = new Float32Array(this.api.memory.buffer)
    this.n = new Uint32Array(this.api.memory.buffer)
    this.pointer = this.api.heap()
    this.start = this.alloc(2621440)
    this.cam = this.alloc(16)
    this.batch = this.alloc(24 * LIMIT)
    this.fixed = fixed
    this.revision = fixed.userData.revision || 0
    fixed.updateMatrixWorld()
    this.visit(fixed)
    this.staticCount = this.count
  }
  private geometry(g: T.BufferGeometry) {
    const found = this.geo.get(g)
    if (found) return found
    const pos = g.getAttribute('position'),
      uv = g.getAttribute('uv'),
      idx = g.index,
      n = pos.count,
      faces = (idx ? idx.count : n) / 3
    if (n > 192) throw Error('Split procedural primitive over 192 vertices')
    const loc = this.alloc(2 + 5 * n + 4 * faces)
    let p = loc / 4
    this.n[p++] = n
    this.n[p++] = faces
    for (let i = 0; i < n; i++) {
      this.f[p++] = pos.getX(i)
      this.f[p++] = pos.getY(i)
      this.f[p++] = pos.getZ(i)
      this.f[p++] = uv.getX(i)
      this.f[p++] = 1 - uv.getY(i)
    }
    const a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3()
    for (let i = 0; i < faces; i++) {
      for (let j = 0; j < 3; j++) this.n[p++] = idx ? idx.getX(i * 3 + j) : i * 3 + j
      a.fromBufferAttribute(pos, this.n[p - 3])
      b.fromBufferAttribute(pos, this.n[p - 2])
      c.fromBufferAttribute(pos, this.n[p - 1])
      b.sub(a).cross(c.sub(a)).normalize()
      this.f[p++] = 0.77 + 0.27 * b.y + 0.11 * b.z + 0.045 * b.x
    }
    this.geo.set(g, loc)
    return loc
  }
  private texture(t: T.Texture, wet?: T.Texture | null) {
    const hit = this.tex.get(t)
    if (t.userData.lettering) {
      if (hit && this.uploaded.get(t) === t.version) return hit
      const src = t.image as HTMLCanvasElement,
        w = src.width,
        h = src.height
      const loc = hit || this.alloc(2 + w * h + (w * h) / 4 + (w * h) / 16)
      const p = loc >> 2
      this.n[p] = w
      this.n[p + 1] = h
      this.n.set(new Uint32Array(src.getContext('2d')!.getImageData(0, 0, w, h).data.buffer), p + 2)
      let at = p + 2 + w * h
      for (const div of [2, 4]) {
        const x = w / div,
          y = h / div
        this.stamp.drawImage(src, 0, 0, x, y)
        this.n.set(new Uint32Array(this.stamp.getImageData(0, 0, x, y).data.buffer), at)
        at += x * y
      }
      this.tex.set(t, loc)
      this.uploaded.set(t, t.version)
      return loc
    }
    if (hit) return hit
    const pix = t.image as HTMLCanvasElement
    let w = pix.width,
      h = pix.height
    const loc = this.alloc(2)
    this.n[loc / 4] = w
    this.n[loc / 4 + 1] = h
    do {
      const pen = sheet(w, h)
      pen.drawImage(pix, 0, 0, w, h)
      const p = this.alloc(w * h)
      const data = pen.getImageData(0, 0, w, h).data
      if (wet) {
        pen.drawImage(wet.image as HTMLCanvasElement, 0, 0, w, h)
        const gloss = pen.getImageData(0, 0, w, h).data
        for (let i = 3; i < data.length; i += 4) data[i] = gloss[i - 2]
      }
      this.n.set(new Uint32Array(data.buffer), p >> 2)
      if (w <= 32 || h <= 32) break
      w >>= 1
      h >>= 1
    } while (true)
    this.tex.set(t, loc)
    return loc
  }
  private submit(o: T.Mesh, m: T.Matrix4) {
    const mat = o.material as T.MeshStandardMaterial,
      d = m.elements,
      fx = mat.userData.fx || mat.userData.wet || 0
    if (this.count === LIMIT) throw Error('Scene command budget exceeded')
    const i = (this.batch >> 2) + 24 * this.count++,
      f = this.f
    f[i] = this.geometry(o.geometry)
    f[i + 1] = (fx <= 0 || fx === 6) && mat.map ? this.texture(mat.map, fx < 0 ? mat.roughnessMap : null) : 0
    const c = mat.color.getHex()
    this.n[i + 2] = ((c & 255) << 16) | (c & 65280) | (c >> 16)
    f[i + 3] = fx
    f[i + 4] = o.geometry.userData.distant
      ? -this.geometry(o.geometry.userData.distant)
      : mat.userData.power || 0
    const ww = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]),
      hh = Math.sqrt(d[4] * d[4] + d[5] * d[5] + d[6] * d[6]),
      dd = Math.sqrt(d[8] * d[8] + d[9] * d[9] + d[10] * d[10])
    f[i + 5] = Math.sqrt(ww * ww + hh * hh + dd * dd) * 0.5
    f[i + 6] = (mat.userData.power || mat.map ? 0.55 : 1.55) / Math.max(ww, hh, dd)
    const a = Math.max(ww, hh, dd),
      b = Math.min(ww, hh, dd),
      med = ww + hh + dd - a - b
    f[i + 7] =
      mat.userData.range ||
      (mat.map || mat.userData.power || a > 8
        ? 195
        : Math.max(26, Math.min(130, 10 + a * 9 + med * 27 + b * 43)))
    f.set(d, i + 8)
    // w component of the first affine column is unused in the rasterizer.
    const shop = o.geometry.userData.outside
    f[i + 11] = mat.map?.userData.lettering
      ? -1
      : o.castShadow
        ? shop && o.geometry.userData.distant
          ? 3
          : mat.alphaTest > 0
            ? 2
            : 1
        : 0
    // Flag exterior detail so a hidden alley never pays to draw the room from behind.
    f[i + 15] = shop || mat.userData.skin === 'facade' || fx === 6 ? 1 : 0
  }
  private visit(o: T.Object3D) {
    if (!o.visible || (o instanceof T.Mesh && !o.material.visible)) return
    if (o instanceof T.InstancedMesh) {
      for (let j = 0; j < o.count; j++) {
        o.getMatrixAt(j, this.m)
        this.submit(
          o,
          o.parent === this.fixed ? this.m : this.scratch.multiplyMatrices(o.matrixWorld, this.m),
        )
      }
    } else if (o instanceof T.Mesh) this.submit(o, o.matrixWorld)
    for (let i = 0; i < o.children.length; i++) this.visit(o.children[i])
  }
  resize(width: number, height: number, detail = true) {
    // The 2x buffer reuses scratch space after the primary
    // color and Z buffers. It is never enabled for an already full-size frame.
    const fine =
      typeof this.api.detail === 'function' &&
      detail &&
      width * height <= 436000 &&
      width * 1.55 < innerWidth * devicePixelRatio
    if (width === this.width && height === this.height && fine === this.fine && this.pixels) return
    this.width = width
    this.height = height
    this.fine = fine
    const w = (this.canvas.width = width * (fine ? 2 : 1))
    const h = (this.canvas.height = height * (fine ? 2 : 1))
    const offset = this.start + (fine ? 8 * width * height : 0)
    this.pixels = new ImageData(new Uint8ClampedArray(this.api.memory.buffer, offset, w * h * 4), w, h)
  }
  render(group: T.Group, camera: T.PerspectiveCamera, rich: boolean, day = false) {
    const a = performance.now()
    if (this.fixed.userData.revision !== this.revision) {
      this.revision = this.fixed.userData.revision
      this.count = 0
      this.visit(this.fixed)
      this.staticCount = this.count
    }
    this.count = this.staticCount
    group.updateMatrixWorld()
    camera.updateMatrixWorld()
    this.visit(group)
    this.f.set(camera.matrixWorldInverse.elements, this.cam / 4)
    const w = this.width,
      h = this.height
    const stage = performance.now()
    const tris = this.api.draw(
      this.start,
      w,
      h,
      h * 0.5 * camera.projectionMatrix.elements[5],
      this.cam,
      this.batch,
      this.count,
      rich ? 1 : 0,
      Math.round(1000 * surfaceY(camera.position.x, camera.position.z)),
      day ? 1 : 0,
      this.staticCount,
      this.revision,
    )
    if (this.fine) this.api.detail(this.start, this.batch, this.staticCount, this.count)
    const end = performance.now()
    this.ctx.putImageData(this.pixels, 0, 0)
    this.staging += (stage - a - this.staging) * 0.085
    this.shade += (end - stage - this.shade) * 0.085
    this.blit += (performance.now() - end - this.blit) * 0.085
    return tris
  }
}
