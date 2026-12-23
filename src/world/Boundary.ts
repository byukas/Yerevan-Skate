import type { XY } from './Kentron'

// The same X/Z metre projection is used by the capsule, the street index and
// the canvas. Yerevan is a multipolygon; an outlying part must never become
// connected by an invented road. The z-slab index bounds point-in-ring cost
// at simulation frequency, even on a detailed administrative boundary.
type Edge = { x: number; z: number; end: number; slope: number }
const span = 64
export class Boundary {
  private lines = new Map<number, Edge[]>()
  constructor(readonly polygons: XY[][][]) {
    if (!polygons.length) throw Error('Нет границы города')
    for (const polygon of polygons)
      for (const ring of polygon) {
        if (ring.length < 3) throw Error('Повреждён контур города')
        let [a, b] = ring[ring.length - 1]
        for (const [u, v] of ring) {
          if (!Number.isFinite(u + v)) throw Error('Повреждена граница города')
          if (b !== v) {
            const e = { x: a, z: b, end: v, slope: (u - a) / (v - b) }
            for (let r = Math.floor(Math.min(b, v) / span); r <= Math.floor(Math.max(b, v) / span); r++) {
              const q = this.lines.get(r) ?? []
              q.push(e)
              this.lines.set(r, q)
            }
          }
          a = u
          b = v
        }
      }
  }
  contains(x: number, z: number) {
    const row = this.lines.get(Math.floor(z / span))
    if (!row || !Number.isFinite(x)) return false
    let on = false
    for (let i = 0; i < row.length; i++) {
      const e = row[i]
      if (z < e.z !== z < e.end && x < e.x + (z - e.z) * e.slope) on = !on
    }
    return on
  }
}
