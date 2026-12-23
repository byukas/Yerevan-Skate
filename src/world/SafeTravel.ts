import { nearby, blocked, streetMatch, surfaceY, type Strip } from './Kentron'
import { inside, rails, surfaces } from './Map'
import type { TravelSpot } from '../ui/PlacesMap'

// Never materialise a player on a roof, a mission prop or a track. The
// destination comes from an actual rendered path, not a free point on DEM.
// In sparse areas prefer an explicit refusal over a kilometre-long correction.
export const landingRadius = 110
const foot = new Set(['pedestrian', 'footway', 'path', 'living_street', 'cycleway'])
const excluded = new Set([
  'steps',
  'ladder',
  'bus_stop',
  'construction',
  'proposed',
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'raceway',
  'rail',
  'railway',
  'platform',
  'bridleway',
  'elevator',
  'corridor',
])
const label = (s: Strip) => s.name || (foot.has(s.kind) ? 'Пешеходный путь' : 'Проезд')
export function safeLanding(x: number, z: number, allows: (x: number, z: number) => boolean): TravelSpot {
  let best: TravelSpot | undefined
  let rank = Infinity
  function candidate(s: Strip, u: number, v: number, dx: number, dz: number, shift: number) {
    const X = u - dz * shift,
      Z = v + dx * shift,
      d = Math.hypot(X - x, Z - z)
    const cost =
      d +
      (foot.has(s.kind) ? 0 : s.kind === 'service' ? 0.7 : 2.5) +
      (Math.abs(shift) < 0.1 && s.w > 5 ? 1.25 : 0)
    if (cost >= rank || d > landingRadius || !allows(X, Z) || blocked(X, Z, 0.83)) return
    if (
      surfaces.some((r) => inside({ x: X, z: Z }, r, 0.8)) ||
      rails.some((r) => Math.abs(X - r.x) < 1.1 && Z >= r.end - 1 && Z <= r.z + 1)
    )
      return
    let clear = true
    nearby(X, Z, 4, (c) => {
      for (const p of c.parked) if ((p.x - X) ** 2 + (p.z - Z) ** 2 < 3.17 ** 2) clear = false
      for (const [a, b] of c.lights) if ((a - X) ** 2 + (b - Z) ** 2 < 1.78 ** 2) clear = false
      for (const [a, b] of c.trees) if ((a - X) ** 2 + (b - Z) ** 2 < 1.22 ** 2) clear = false
    })
    if (!clear) return
    const Y = surfaceY(X, Z)
    // Face the path in the first direction that provides an open run-out.
    for (const direction of [1, -1]) {
      const a = X + dx * 2.5 * direction,
        b = Z + dz * 2.5 * direction
      if (!allows(a, b) || blocked(a, b, 0.72) || Math.abs(Y - surfaceY(a, b)) > 0.95 || !Number.isFinite(Y))
        continue
      best = { x: X, z: Z, a: Math.atan2(dx * direction, -dz * direction), distance: d, street: label(s) }
      rank = cost
      break
    }
  }
  nearby(x, z, landingRadius + 18, (c) => {
    for (const s of c.strips) {
      if (s.quiet || excluded.has(s.kind) || s.w < 0.85) continue
      const [ax, az] = s.a,
        dx = s.b[0] - ax,
        dz = s.b[1] - az,
        len = Math.hypot(dx, dz)
      if (len < 0.1) continue
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (len * len)))
      const margin = Math.max(0, s.w * 0.5 - 0.87)
      const nx = dx / len,
        nz = dz / len
      const nearest = Math.max(-margin, Math.min(margin, (z - az) * nx - (x - ax) * nz))
      // Sample alternatives if the exact projection touches a parked car.
      for (const r of [t, 0.12, 0.5, 0.88]) {
        const X = ax + dx * r,
          Z = az + dz * r
        if (Math.hypot(X - x, Z - z) > Math.min(landingRadius, rank) + margin) continue
        candidate(s, X, Z, nx, nz, nearest)
        if (margin > 0.1) {
          candidate(s, X, Z, nx, nz, 0)
          candidate(s, X, Z, nx, nz, margin)
          candidate(s, X, Z, nx, nz, -margin)
        }
      }
    }
  })
  if (!best) throw Error('В пределах ' + landingRadius + ' м нет безопасной улицы. Выбери другую точку.')
  const actual = streetMatch(best.x, best.z)
  if (actual.matched && actual.name === actual.matched && !actual.area) best.street = actual.name
  return best
}
