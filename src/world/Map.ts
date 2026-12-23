import { park } from './Kentron'
export { animateTraffic as traffic, fleet as cars } from './Kentron'
// World units are metres. The same measurements drive rendering, physics and navigation.
export type Pt = { x: number; z: number }
export type Rect = Pt & { w: number; d: number }
export type Rail = Pt & { end: number; y: number; ey: number; id: string }
export type Surface = Rect & {
  h: number
  kind: 'steps' | 'approach' | 'ledge' | 'box' | 'quarter' | 'dock'
  dir?: number
}
export const surfaces: Surface[] = [],
  rails: Rail[] = []
export const posters = [667, 649, 623, 598].map((z) => ({ x: -78, z }))
export const gates = [
  [49, 296],
  [54.2, 278],
  [53.1, 258],
  [50.8, 238],
  [55, 218],
  [61.4, 198],
  [64.9, 178],
  [62.6, 158],
].map(([x, z]) => ({ x, z }))
export function rng(seed = 467) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export const plaza = (p: Pt) => Math.abs(p.x - park.x) <= 18.8 && Math.abs(p.z - park.z) <= 18.8
export const subway: Rail = {
  id: 'subway',
  x: park.x + 17.1,
  z: park.z + 10.5,
  end: park.z - 2,
  y: 1.63,
  ey: 0.82,
}
rails.push(subway, { id: 'pool', x: park.x - 5, z: park.z + 7, end: park.z - 6, y: 0.73, ey: 0.73 })
surfaces.push(
  { x: subway.x, z: park.z + 14, w: 3.6, d: 7, h: 0.81, kind: 'approach' },
  { x: subway.x, z: park.z + 4.25, w: 3.6, d: 12.5, h: 0.81, kind: 'steps' },
)
for (const p of posters) {
  surfaces.push({ ...p, w: 2.6, d: 5, h: 0.68, kind: 'ledge' })
  rails.push({ x: p.x - 1.15, z: p.z + 2.5, end: p.z - 2.5, id: 'coping' + p.z, y: 0.72, ey: 0.72 })
}
for (const s of [-1, 1]) {
  surfaces.push(
    { x: park.x, z: park.z + s * 14, w: 15, d: 5, h: 2.3, dir: s, kind: 'quarter' },
    { x: park.x + s * 10, z: park.z + s * 4, w: 2.5, d: 7, h: 0.68, kind: 'ledge' },
  )
  rails.push({
    x: park.x + s * 9,
    z: park.z + s * 4 + 3.5,
    end: park.z + s * 4 - 3.5,
    y: 0.73,
    ey: 0.73,
    id: 'plaza' + s,
  })
  surfaces.push({ x: park.x + 24 * s, z: park.z - 14, w: 3, d: 10, h: 1.55, kind: 'dock' })
}
surfaces.push({ x: park.x, z: park.z, w: 5, d: 9, h: 0.87, kind: 'box' })
export function inside(p: Pt, b: Rect, r = 0) {
  return Math.abs(p.x - b.x) < b.w * 0.5 + r && Math.abs(p.z - b.z) < b.d * 0.5 + r
}
export function slope(s: Surface, z: number) {
  const v = (z - s.z) / s.d + 0.5
  switch (s.kind) {
    case 'ledge':
      return s.h
    case 'box':
      return s.h * Math.min(1, 3 * v, 3 - 3 * v)
    case 'quarter': {
      const f = s.dir === 1 ? v : 1 - v
      return s.h * (1 - Math.sqrt(Math.max(0, 1 - f * f)))
    }
    case 'steps':
      return s.h * v
    default:
      return s.h * (1 - v)
  }
}
export function floorAt(x: number, z: number) {
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i]
    if (Math.abs(x - s.x) <= s.w * 0.5 && Math.abs(z - s.z) <= s.d * 0.5) return slope(s, z)
  }
  return 0
}
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z)
export const railY = (r: Rail, z: number) => r.y + ((r.ey - r.y) * (z - r.z)) / (r.end - r.z)
