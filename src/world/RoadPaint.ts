import { type Cell, type Crossing, type Strip, nearby, surfaceY } from './Kentron'
import { Batch, cube } from './Primitives'
import type { TextureFactory } from './TextureFactory'

// A stripe is long in the direction of car travel, with successive stripes
// across the street. Skew follows the mapped crossing at oblique junctions.
export function stripes([x, z, angle, width, band, k]: Crossing) {
  const count = Math.max(3, Math.round(width / 0.98))
  const pitch = (width - 0.16) / (count - 0.43),
    thickness = pitch * 0.57
  const u = Math.cos(angle),
    v = Math.sin(angle)
  return Array.from({ length: count }, (_, i) => {
    const offset = (i - (count - 1) * 0.5) * pitch
    return { x: x + (u * k - v) * offset, z: z + (v * k + u) * offset, angle, band, thickness, offset }
  })
}

// Roads are pairs of triangles fitted to the local relief. Reconstruct their
// exact upper surface under the paint rather than sinking into the asphalt on
// steep Tamanyan corners. This only runs while a sector is being baked.
function cap(r: Strip, x: number, z: number) {
  const { a, b, w } = r
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const u = (b[0] - a[0]) / len,
    v = (b[1] - a[1]) / len,
    end = 0.076 + Math.min(0.94, w * 0.11)
  const s = ((x - a[0]) * u + (z - a[1]) * v + end) / (len + 2 * end)
  const t = ((z - a[1]) * u - (x - a[0]) * v) / w + 0.5
  if (s < -0.01 || s > 1.01 || t < -0.01 || t > 1.01) return -Infinity
  const x0 = a[0] - end * u,
    z0 = a[1] - end * v,
    x1 = b[0] + end * u,
    z1 = b[1] + end * v
  const dx = v * w * 0.5,
    dz = -u * w * 0.5
  const q = surfaceY(x0 - dx, z0 - dz),
    p = surfaceY(x1 + dx, z1 + dz)
  return (
    0.002 +
    (s + t <= 1
      ? (1 - s - t) * surfaceY(x0 + dx, z0 + dz) + q * t + p * s
      : (s + t - 1) * surfaceY(x1 - dx, z1 - dz) + q * (1 - s) + p * (1 - t))
  )
}
const paths = new Set(['footway', 'steps', 'path', 'track', 'pedestrian', 'bus_stop'])
export function roadPaint(tile: Cell, b: Batch, texture: TextureFactory) {
  for (const [x, z, a, len, style] of tile.edges) {
    if (style === 0) {
      const u = Math.cos(a) * len * 0.5,
        v = Math.sin(a) * len * 0.5
      const pitch = Math.atan2(surfaceY(x + u, z + v) - surfaceY(x - u, z - v), len)
      b.put(x, 0.034, z, len, 0.104, 0.154, texture.curb, cube, -a, 0, pitch)
    } else b.flat(x, 0.031, z, len, style === 1 ? 0.106 : 0.132, style === 1 ? 0xa7adbc : 0xc8c6bf, -a)
  }
  for (const crossing of tile.crossings) {
    const [x, z, a, width, band, skew, kind] = crossing
    const near: Strip[] = []
    nearby(x, z, width * 1.5 + 12, (q) => {
      for (const r of q.strips) if (!paths.has(r.kind)) near.push(r)
    })
    const paint = new Batch((X, Z) => {
      let height = surfaceY(X, Z) - 0.005
      for (const r of near) height = Math.max(height, cap(r, X, Z))
      return height
    })
    const u = Math.cos(a),
      v = Math.sin(a)
    for (const s of stripes(crossing)) {
      const p = s.thickness * 0.5
      // A subtly worn white finish, with yellow alternate stripes only where
      // the local record explicitly says zebra:bicolour.
      const tone =
        kind === 2 && Math.round(((s.offset + width / 2) / s.thickness) * 0.57) % 2 ? 0xeac157 : texture.zebra
      paint.slab(
        s.x + v * p - (u * band) / 2,
        s.z - u * p - (v * band) / 2,
        -v * 2 * p,
        u * 2 * p,
        u * band,
        v * band,
        tone,
        0.046,
      )
    }
    if (kind === 3)
      for (const sign of [-1, 1]) {
        const l = sign * (band * 0.5 - 0.06)
        paint.flat(
          x + l * u,
          0.053,
          z + l * v,
          width * Math.hypot(1, skew),
          0.115,
          texture.zebra,
          -Math.atan2(v * skew + u, u * skew - v),
        )
      }
    for (const line of paint.buckets.values())
      for (const matrix of line.ps) b.matrix(line.m, line.geo, matrix)
  }
}
