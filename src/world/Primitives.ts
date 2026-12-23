import * as T from 'three'
import { sheet, tex } from './TextureFactory'
export const cube = new T.BoxGeometry(1, 1, 1)
export const cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 8)
export const cone = new T.CylinderGeometry(0.05, 0.5, 1, 8)
export const ball = new T.SphereGeometry(0.5, 9, 6)
export const quad = new T.PlaneGeometry(1, 1)
const materials = new Map<string, T.Material>()
export type Paint = number | string | T.Material
export function material(c: Paint, lit = 0, fx = 0) {
  if (typeof c === 'object') return c
  const key = c + ':' + lit + ':' + fx
  let m = materials.get(key)
  if (m) return m
  if (fx) {
    const p = sheet(96, 96)
    const a = p.createImageData(96, 96)
    for (let i = 0; i < 96 * 96; i++) {
      const u = ((i % 96) - 48) / 48,
        v = (((i / 96) | 0) - 48) / 48,
        t = (v + 1) / 2
      let d = 1 - Math.sqrt(u * u + v * v)
      let alpha = d < 0 ? 0 : d * d
      if (fx === 2) alpha = Math.max(0, 1 - Math.abs(u) / (0.1 + 0.9 * t)) * (1 - t) * 0.75
      if (fx === 5) alpha *= 0.15 + 0.85 * Math.sin(t * 143 + Math.sin(t * 93)) ** 4
      a.data[i * 4] = a.data[i * 4 + 1] = a.data[i * 4 + 2] = 255
      a.data[i * 4 + 3] = alpha * 255
    }
    p.putImageData(a, 0, 0)
    m = new T.MeshBasicMaterial({
      map: tex(p),
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      blending: fx === 3 ? T.NormalBlending : T.AdditiveBlending,
      color: c,
      opacity: lit,
      toneMapped: false,
    })
    m.userData.fx = fx
  } else
    m = new T.MeshStandardMaterial({
      color: c,
      roughness: 0.78,
      metalness: 0.08,
      emissive: c,
      emissiveIntensity: lit,
    })
  m.userData.power = lit
  materials.set(key, m)
  return m
}
export function part(
  g: T.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  c: Paint,
  shape: T.BufferGeometry = cube,
  lit = 0,
) {
  const m = new T.Mesh(shape, material(c, lit))
  m.position.set(x, y, z)
  m.scale.set(w, h, d)
  g.add(m)
  return m
}
export function joint(g: T.Object3D, x: number, y: number, z: number) {
  const j = new T.Group()
  j.position.set(x, y, z)
  g.add(j)
  return j
}
const dummy = new T.Object3D()

// Terrain uses two instanced triangles per square. The same two geometries
// carry UVs in both renderers, with the surveyed corners in the instance matrix.
function wedge(reverse: boolean) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0], 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(reverse ? [1, 1, 0, 1, 1, 0] : [0, 0, 1, 0, 0, 1], 2))
  g.computeVertexNormals()
  return g
}
const wedgeA = wedge(false),
  wedgeB = wedge(true)
type Row = { geo: T.BufferGeometry; m: T.Material; ps: T.Matrix4[] }
export class Batch {
  readonly buckets = new Map<string, Row>()
  count = 0
  // Optional shop frame. Its X axis follows exactly one OSM frontage.
  frame?: T.Matrix4
  constructor(private readonly elevation: (x: number, z: number) => number = () => 0) {}
  matrix(c: Paint, shape: T.BufferGeometry, matrix: T.Matrix4) {
    const m = material(c),
      k = shape.id + ':' + m.uuid
    let row = this.buckets.get(k)
    if (!row) {
      row = { geo: shape, m, ps: [] }
      this.buckets.set(k, row)
    }
    row.ps.push(matrix)
    this.count++
  }
  put(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: Paint,
    shape: T.BufferGeometry = cube,
    ry = 0,
    rx = 0,
    rz = 0,
    lit = 0,
  ) {
    dummy.position.set(x, y, z)
    dummy.rotation.set(rx, ry, rz, 'YXZ')
    dummy.scale.set(w, h, d)
    dummy.updateMatrix()
    const m = dummy.matrix.clone()
    if (this.frame) m.premultiply(this.frame)
    const e = m.elements,
      X = e[12],
      Z = e[14]
    e[13] += this.elevation(X, Z)
    if (y <= 0.2 && Math.abs(rx) > 1.44) {
      for (let k = 0; k <= 4; k += 4) {
        const u = e[k] * 0.5,
          v = e[k + 2] * 0.5
        e[k + 1] += this.elevation(X + u, Z + v) - this.elevation(X - u, Z - v)
      }
    }
    this.matrix(material(c, lit), shape, m)
  }
  flat(x: number, y: number, z: number, w: number, d: number, c: Paint, ry = 0) {
    this.put(x, y, z, w, d, 1, c, quad, ry, -Math.PI / 2)
  }
  tri(
    x: number,
    z: number,
    u: number,
    v: number,
    a: number,
    b: number,
    c: Paint,
    bias: number,
    second = false,
    level?: number,
  ) {
    const y = level ?? this.elevation(x, z),
      p = (level ?? this.elevation(x + u, z + v)) - y,
      q = (level ?? this.elevation(x + a, z + b)) - y
    this.matrix(
      c,
      second ? wedgeB : wedgeA,
      new T.Matrix4().set(
        u,
        a,
        0,
        x + (u + a) / 2,
        p,
        q,
        1,
        y + (p + q) / 2 + bias,
        v,
        b,
        0,
        z + (v + b) / 2,
        0,
        0,
        0,
        1,
      ),
    )
  }
  slab(x: number, z: number, u: number, v: number, a: number, b: number, c: Paint, bias: number) {
    this.tri(x, z, u, v, a, b, c, bias)
    this.tri(x + u + a, z + v + b, -u, -v, -a, -b, c, bias, true)
  }
}
// One graphics buffer per primitive/material, reused as the hot neighborhood
// moves. Do not repeatedly allocate or traverse all city objects per frame.
export class PagePool {
  private meshes = new Map<string, T.InstancedMesh>()
  constructor(private fixed: T.Group) {}
  show(batches: Batch[]) {
    const shown = new Set<Batch>()
    const visible = new Map<string, { length: number; parts: Row[] }>()
    let count = 0
    for (const b of batches) {
      if (count + b.count > 28200) continue
      count += b.count
      shown.add(b)
      for (const [key, row] of b.buckets) {
        let out = visible.get(key)
        if (!out) {
          out = { length: 0, parts: [] }
          visible.set(key, out)
        }
        out.length += row.ps.length
        out.parts.push(row)
      }
    }
    for (const [key, m] of this.meshes)
      if (!visible.has(key)) {
        m.count = 0
        m.visible = false
      }
    for (const [key, v] of visible) {
      let m = this.meshes.get(key)
      const src = v.parts[0]
      if (!m || m.instanceMatrix.count < v.length) {
        if (m) {
          this.fixed.remove(m)
          m.dispose()
        }
        m = new T.InstancedMesh(src.geo, src.m, 2 ** Math.ceil(Math.log2(Math.max(16, v.length * 1.2))))
        m.instanceMatrix.setUsage(T.DynamicDrawUsage)
        m.receiveShadow = !src.m.transparent
        m.matrixAutoUpdate = false
        m.frustumCulled = false
        this.fixed.add(m)
        this.meshes.set(key, m)
      }
      m.visible = true
      let i = 0
      for (const r of v.parts) for (const p of r.ps) m.setMatrixAt(i++, p)
      m.count = i
      m.instanceMatrix.clearUpdateRanges()
      m.instanceMatrix.addUpdateRange(0, i * 16)
      m.instanceMatrix.needsUpdate = true
    }
    this.fixed.updateMatrixWorld(true)
    this.fixed.userData.revision = (this.fixed.userData.revision || 0) + 1
    this.fixed.userData.count = count
    return shown
  }
}
