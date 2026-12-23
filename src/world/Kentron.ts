import { atStation } from './South'
import { updateTumble, type PedestrianHit } from './CrowdImpact'
import { JunctionTraffic } from './JunctionTraffic'
// +X east, +Z south. Coordinates are the source map's projected metres.
export type XY = [number, number]
type Footprint = [string, number, number, XY[][], string]
export type Road = [string, string, number, XY[], string]
export type Tree = [number, number, number, number]
type Track = [XY[], number, number, number]
export type Decor = [number, number, number, number, number]
export type Crossing = [
  x: number,
  z: number,
  theta: number,
  width: number,
  band: number,
  skew: number,
  kind: number,
  way: number,
  node: number,
]
export type Stroke = [x: number, z: number, theta: number, length: number, kind: number, coreSource?: number]
export type Reservation = [id: number, enter: number, exit: number]
export type Kentron = {
  locks: Reservation[][]
  crossings: Crossing[]
  edges: [number, number, number, number, number][]
  quiet: number[]
  origin: XY
  scale: XY
  x0: number
  z0: number
  dem: { columns: number; step: number; rows: number; heights: number[] }
  buildings: Footprint[]
  roads: Road[]
  trees: Tree[]
  cars: Track[]
  walks: Track[]
  furniture: Decor[]
  parked: [number, number, number][]
}
export type House = {
  id: string
  height: number
  seed: number
  rings: XY[][]
  x: number
  z: number
  w: number
  d: number
  use: string
}
export type Strip = {
  a: XY
  b: XY
  w: number
  kind: string
  name: string
  id: string
  quiet: boolean
}
export type Lane = {
  locks?: Reservation[]
  path: XY[]
  length: number
  run: number[]
  speed: number
  gap: number
  phase: number
  id: number
}
export type Pad = { x: number; z: number; angle: number; id: number }
export type Cell = {
  x: number
  z: number
  walls: House[]
  strips: Strip[]
  edges: Stroke[]
  crossings: Crossing[]
  trees: Tree[]
  lights: Decor[]
  drives: Lane[]
  walks: Lane[]
  parked: Pad[]
}
export const regions = new Map<number, Cell>(),
  blocks: House[] = []
export const grid = 32
export const idx = (x: number, z: number) => Math.floor(x / grid) + Math.floor(z / grid) * 4096
export let atlas: Kentron
// Core 2.7 is immutable. Outside its rectangle only loaded tiles are allowed
// to supply terrain or accept a rider. No remote sample clamps to the old edge.
export type Coverage = {
  terrain: (x: number, z: number) => Kentron | undefined
  rideable: (x: number, z: number) => boolean
}
let cover: Coverage | undefined
export const core = { left: 0, right: 0, north: 0, south: 0 }
export const withinCore = (x: number, z: number) =>
  x >= core.left && x <= core.right && z >= core.north && z <= core.south
export function extendMap(coverage: Coverage, bounds: [number, number, number, number]) {
  cover = coverage
  const [left, north, right, south] = bounds
  Object.assign(extent, { left, north, right, south })
}
export const validMove = (x: number, z: number) => !cover || cover.rideable(x, z)

// Boot-time constants come from the active terrain, including asymmetric
// extensions. A fixed, symmetric clamp would create an invisible old edge.
export const extent = { left: -1200, right: 1200, north: -1600, south: 1600 }

const ext = (mn: number, mx: number) => [Math.floor(mn / grid) * grid, Math.floor(mx / grid) * grid]
export function nearby(x: number, z: number, r: number, visit: (c: Cell) => void) {
  const [a, b] = ext(x - r, x + r),
    [c, d] = ext(z - r, z + r)
  for (let i = a; i <= b; i += grid)
    for (let j = c; j <= d; j += grid) {
      const v = regions.get(idx(i, j))
      if (v) visit(v)
    }
}
export function surfaceY(x: number, z: number) {
  if (!atlas) return 0
  const sample = !cover || withinCore(x, z) ? atlas : (cover.terrain(x, z) ?? atlas)
  const { columns: w, rows: h, step, heights: a } = sample.dem
  const u = Math.max(0, Math.min(w - 1, (x - sample.x0) / step)),
    v = Math.max(0, Math.min(h - 1, (z - sample.z0) / step))
  const i = Math.min(w - 2, u | 0),
    j = Math.min(h - 2, v | 0),
    k = i + j * w
  // Use the same diagonal split as each 20 m ground quad; this keeps the board,
  // marks and pedestrian shadows in contact. Grade is compressed for the arcade.
  const dx = u - i,
    dz = v - j
  return (
    ((dx + dz <= 1
      ? a[k] + (a[k + 1] - a[k]) * dx + (a[k + w] - a[k]) * dz
      : a[k + w + 1] + (a[k + w] - a[k + w + 1]) * (1 - dx) + (a[k + 1] - a[k + w + 1]) * (1 - dz)) -
      1000) *
    0.52
  )
}
export function initMap(data: Kentron) {
  const { columns, rows, step, heights } = data.dem
  if (columns < 2 || rows < 2 || heights.length !== columns * rows || step <= 0)
    throw Error('Неполная карта высот')
  Object.assign(extent, {
    left: data.x0,
    right: data.x0 + (columns - 1) * step,
    north: data.z0,
    south: data.z0 + (rows - 1) * step,
  })
  Object.assign(core, extent)
  cover = undefined
  atlas = data
  resetTraffic()
  blocks.length = 0
  regions.clear()
  indexCells(data, regions, blocks)
}
export function resetTraffic() {
  releaseManualVehicle()
  motor.reset()
  stablePads.fill(undefined)
  stableWalk.fill(undefined)
  for (const c of fleet) c.live = false
  fx = Infinity
  fz = Infinity
  cut = 0
  for (const c of citizens) {
    c.live = false
    c.route = undefined
  }
  resetCrowdHits()
}
export function refreshTraffic() {
  fx = Infinity
  fz = Infinity
}
// Repeated lanes can cross several 800 m tiles. A deterministic namespace
// keeps independent chunks in sync without retaining unloaded path objects.
function routeId(path: XY[], phase: number) {
  let h = 2166136261
  for (const v of [...path[0], ...path[path.length - 1], ...path[path.length >> 1], phase, path.length])
    h = Math.imul(h ^ Math.round(v * 100), 16777619)
  return (h >>> 0) + 1000000
}
export function indexCells(data: Kentron, index: Map<number, Cell>, houses?: House[]) {
  const cell = (x: number, z: number) => {
    const i = idx(x, z)
    let v = index.get(i)
    if (!v) {
      v = {
        x: (Math.floor(x / grid) + 0.5) * grid,
        z: (Math.floor(z / grid) + 0.5) * grid,
        walls: [],
        strips: [],
        edges: [],
        crossings: [],
        trees: [],
        lights: [],
        drives: [],
        walks: [],
        parked: [],
      }
      index.set(i, v)
    }
    return v
  }
  function across(x0: number, z0: number, x1: number, z1: number, fn: (c: Cell) => void) {
    const [a, b] = ext(x0, x1),
      [c, d] = ext(z0, z1)
    for (let i = a; i <= b; i += grid) for (let j = c; j <= d; j += grid) fn(cell(i, j))
  }

  for (const [id, height, seed, rings, use] of data.buildings) {
    let a = Infinity,
      b = -Infinity,
      c = Infinity,
      d = -Infinity
    for (const [x, z] of rings[0]) {
      a = Math.min(a, x)
      b = Math.max(b, x)
      c = Math.min(c, z)
      d = Math.max(d, z)
    }
    const h = { id, height, seed, rings, use, x: (a + b) / 2, z: (c + d) / 2, w: b - a, d: d - c }
    houses?.push(h)
    across(a - 0.7, c - 0.7, b + 0.7, d + 0.7, (q) => q.walls.push(h))
  }
  const quiet = new Set(data.quiet)
  let roadIndex = -1
  for (const [id, kind, w, path, name] of data.roads) {
    const silent = quiet.has(++roadIndex)
    for (let i = 1; i < path.length; i++) {
      let [x, z] = path[i - 1]
      const dx = path[i][0] - x,
        dz = path[i][1] - z,
        dist = Math.hypot(dx, dz)
      if (dist < 0.06) continue
      const parts = Math.ceil(dist / 11)
      for (let j = 0; j < parts; j++) {
        const b: XY = [path[i - 1][0] + (dx * (j + 1)) / parts, path[i - 1][1] + (dz * (j + 1)) / parts]
        cell((x + b[0]) * 0.5, (z + b[1]) * 0.5).strips.push({
          a: [x, z],
          b,
          w,
          name,
          id,
          kind,
          quiet: silent,
        })
        x = b[0]
        z = b[1]
      }
    }
  }
  for (const c of data.crossings) cell(c[0], c[1]).crossings.push(c)
  let line = -1
  for (const [x, z, a, b, kind] of data.edges) {
    line++
    const u = (a - x) * 0.01,
      v = (b - z) * 0.01,
      length = Math.hypot(u, v),
      theta = Math.atan2(v, u)
    const n = Math.ceil(length / (kind === 1 ? 7.4 : 9))
    for (let i = 0; i < n; i++) {
      const X = x * 0.01 + (u * (i + 0.5)) / n,
        Z = z * 0.01 + (v * (i + 0.5)) / n
      cell(X, Z).edges.push([
        X,
        Z,
        theta,
        kind === 1 ? Math.min(2.72, (length / n) * 0.45) : length / n,
        kind,
        houses ? line : undefined,
      ])
    }
  }
  for (const a of data.trees) cell(a[0], a[1]).trees.push(a)
  for (const a of data.furniture) cell(a[0], a[1]).lights.push(a)
  data.parked.forEach(([x, z, angle], id) =>
    cell(x, z).parked.push({ x, z, angle, id: houses ? id : routeId([[x, z]], angle) }),
  )
  for (const kind of ['drives', 'walks'] as const) {
    ;(kind === 'drives' ? data.cars : data.walks).forEach(([path, speed, gap, phase], id) => {
      const run = [0],
        seen = new Set<Cell>()
      for (let i = 1; i < path.length; i++) {
        const [x, z] = path[i - 1],
          dx = path[i][0] - x,
          dz = path[i][1] - z,
          n = Math.hypot(dx, dz)
        run.push(run[i - 1] + n)
        for (let j = 0; j <= n + 12; j += 12)
          seen.add(cell(x + dx * Math.min(1, j / n || 0), z + dz * Math.min(1, j / n || 0)))
      }
      const length = run[run.length - 1]
      if (length < 2) return
      const r = {
        id: houses ? id : routeId(path, phase),
        path,
        length,
        speed,
        gap,
        phase,
        run,
        locks: kind === 'drives' ? data.locks[id] : undefined,
      }
      for (const q of seen) q[kind].push(r)
    })
  }
}
const empty: House[] = []
export const wallsAt = (x: number, z: number) => regions.get(idx(x, z))?.walls ?? empty
// Exact exterior and courtyard edges; local broad phase is independent of graphics LOD.
const tmp = { x: 0, z: 0 }
export function wallContact(x: number, z: number, b: House, r: number) {
  if (Math.abs(x - b.x) > b.w / 2 + r || Math.abs(z - b.z) > b.d / 2 + r) return
  let inner = false,
    nearest = Infinity,
    ox = 0,
    oz = 0
  for (const loop of b.rings) {
    let p = loop[loop.length - 1]
    for (const q of loop) {
      const u = q[0] - p[0],
        v = q[1] - p[1],
        a = x - p[0],
        c = z - p[1]
      if (q[1] > z !== p[1] > z && a < (u * c) / v) inner = !inner
      const t = Math.max(0, Math.min(1, (a * u + c * v) / (u * u + v * v || 1)))
      const dx = a - u * t,
        dz = c - v * t,
        d = dx * dx + dz * dz
      if (d < nearest) {
        nearest = d
        ox = dx
        oz = dz
      }
      p = q
    }
  }
  if (!inner && nearest >= r * r) return
  const f = (inner ? -r : r) / (Math.sqrt(nearest) || 1) - 1
  tmp.x = ox * f
  tmp.z = oz * f
  return tmp
}
export function blocked(x: number, z: number, r = 0.2) {
  return wallsAt(x, z).some((b) => !!wallContact(x, z, b, r))
}
export const start = { x: 93, z: -509, a: Math.atan2(11, 155) },
  finish = { x: 104, z: -664 }
export const park = { x: 85, z: -131 }
// A road label is a map query, not a mission name. Strip midpoints are at
// most 5.5 m from their ends. A 24 m local search covers the widest mapped
// road + pavement, even when the player and the segment occupy different cells.
export function streetMatch(x: number, z: number, last = '', dx = 0, dz = 0) {
  const landmark =
    Math.abs(x - park.x) < 41 && Math.abs(z - park.z) < 48
      ? 'Площадь Свободы · Опера'
      : Math.abs(x - 124) < 58 && Math.abs(z + 716) < 68
        ? 'Каскад'
        : Math.abs(x + 100) < 109 && Math.abs(z - 664) < 98
          ? 'Площадь Республики'
          : atStation(x, z)
            ? 'Ереванский вокзал'
            : ''
  const run = Math.hypot(dx, dz)
  let road = '',
    score = Infinity,
    edge = Infinity,
    gap = Infinity,
    unnamed = false
  nearby(x, z, 24, (c) => {
    for (const { a, b, w, name, kind } of c.strips) {
      if (kind === 'bus_stop') continue
      const u = b[0] - a[0],
        v = b[1] - a[1],
        px = x - a[0],
        pz = z - a[1],
        sq = u * u + v * v
      const f = Math.min(1, Math.max(0, (px * u + pz * v) / sq))
      const d = Math.sqrt((px - u * f) ** 2 + (pz - v * f) ** 2),
        out = d - w * 0.5
      if (!name) {
        if (out < 0 && w >= 3.4 && kind !== 'footway' && kind !== 'path') unnamed = true
        continue
      }
      if (d > 18 || out > 8) continue
      // Bias the match by road width, alignment and a small hold margin inside
      // the existing corridor. Do not stick to an old road when leaving it.
      const alignment = run > 0.18 ? Math.abs((dx * u + dz * v) / (run * Math.sqrt(sq))) : 0
      const value =
        Math.max(0, out) * 0.86 +
        d * 0.14 -
        (out <= 1.5 ? alignment * 1.12 : 0) -
        (last === name && out < 2.2 ? 1.12 : 0)
      if (value < score) {
        score = value
        road = name
        edge = out
        gap = d
      }
    }
  })
  const onRoad = !!road && (edge <= 0.4 || (!unnamed && edge <= 3.1))
  const area = landmark.toLowerCase() === road.toLowerCase() ? '' : landmark
  if (onRoad) return { name: road, area, matched: road }
  if (landmark) return { name: landmark, area: '', matched: '' }
  if (road && gap <= 16) return { name: road, area: 'Рядом с улицей', matched: '' }
  return { name: z > 1600 || !withinCore(x, z) ? 'Ереван' : 'Кентрон', area: 'Улица не указана', matched: '' }
}
export function streetAt(x: number, z: number) {
  const a = streetMatch(x, z)
  return a.area ? a.name + ' · ' + a.area : a.name
}
export class StreetTracker {
  private last = ''
  private x = Infinity
  private z = Infinity
  track(x: number, z: number) {
    const dx = x - this.x,
      dz = z - this.z,
      local = dx * dx + dz * dz < 49
    const place = streetMatch(x, z, local ? this.last : '', local ? dx : 0, local ? dz : 0)
    this.x = x
    this.z = z
    this.last = place.matched
    return place
  }
}
export type Vehicle = {
  x: number
  z: number
  w: number
  d: number
  angle: number
  mph: number
  braking: boolean
  paint: number
  damage?: number
  frontDamage?: number
  rearDamage?: number
  sideDamage?: number
  doorSide?: number
  doorOpen?: number
  waitingDriver?: boolean
  live: boolean
}
export type Citizen = {
  x: number
  z: number
  angle: number
  live: boolean
  route?: number
  fall?: number
  gait?: number
  pace?: number
  hit?: PedestrianHit
}
export const fleet: Vehicle[] = Array.from({ length: 26 }, (_, i) => ({
  x: 0,
  z: 0,
  w: 1.86,
  d: 4.25,
  angle: 0,
  mph: 0,
  braking: false,
  paint: i % 5,
  live: false,
}))
export const motor = new JunctionTraffic(fleet)
export const citizens: Citizen[] = Array.from({ length: 19 }, () => ({ x: 0, z: 0, angle: 0, live: false }))
export function resetCrowdHits() {
  for (const c of citizens) {
    c.hit = undefined
    c.fall = c.gait = 0
  }
}
type Trip = { id: number; lane: Lane; phase: number; x: number; z: number; angle: number; rank: number }
const walks: Trip[] = [],
  drives: Lane[] = [],
  stops: Pad[] = []
let parkingFilter: ((pad: Pad) => boolean) | undefined
export function setParkingFilter(filter?: (pad: Pad) => boolean) {
  parkingFilter = filter
  refreshTraffic()
}
let manualCar: Vehicle | undefined
let manualBay: number | undefined
let arrivalPickup = false
export function showArrivalPickup(enabled: boolean) {
  arrivalPickup = enabled
  refreshTraffic()
}
export const grabSpeed = 0.82
export function claimManualVehicle(car: Vehicle) {
  if (manualCar === car) return true
  const i = fleet.indexOf(car) - motor.capacity
  if (i < -motor.capacity || !car.live || (i < 0 && (!motor.isOccupied(car) || car.mph > grabSpeed)))
    return false
  releaseManualVehicle()
  manualCar = car
  car.waitingDriver = false
  manualBay = i >= 0 ? stablePads[i]?.id : undefined
  if (i >= 0) stablePads[i] = undefined
  motor.setManualCar(car)
  motor.park()
  refreshTraffic()
  return true
}
export function releaseManualVehicle() {
  if (!manualCar) return
  manualCar.live = false
  manualCar.damage = manualCar.frontDamage = manualCar.rearDamage = manualCar.sideDamage = 0
  manualCar.doorOpen = manualCar.doorSide = 0
  manualCar.mph = 0
  manualCar.braking = false
  manualCar = undefined
  manualBay = undefined
  motor.setManualCar(undefined)
  refreshTraffic()
}
let fx = Infinity,
  fz = Infinity,
  cut = 0
function rebuild(x: number, z: number) {
  fx = x
  fz = z
  walks.length = drives.length = stops.length = 0
  const seen = { walks: new Set<number>(), drives: new Set<number>() }
  nearby(x, z, 112, (c) => {
    for (const pad of c.parked) if (pad.id !== manualBay) stops.push(pad)
    for (const key of ['drives', 'walks'] as const) {
      for (const lane of c[key]) {
        if (seen[key].has(lane.id)) continue
        seen[key].add(lane.id)
        if (key === 'drives') {
          drives.push(lane)
          continue
        }
        const n = Math.max(1, Math.floor(lane.length / Math.max(11, lane.gap)))
        for (let i = 0; i < n; i++)
          walks.push({
            id: lane.id * 4096 + i,
            lane,
            phase: lane.phase + (i * lane.length) / n,
            x: 0,
            z: 0,
            angle: 0,
            rank: 0,
          })
      }
    }
  })
  stops.sort((u, v) => (u.x - x) ** 2 + (u.z - z) ** 2 - ((v.x - x) ** 2 + (v.z - z) ** 2))
  if (parkingFilter) {
    // Only inspect local bays, nearest first, until every visible slot can be filled.
    let accepted = 0
    for (let i = 0; i < stops.length && accepted < 12; i++) {
      if (parkingFilter(stops[i])) stops[accepted++] = stops[i]
    }
    stops.length = accepted
  }
  const claimedBay = manualCar ? fleet.indexOf(manualCar) - motor.capacity : -1
  stable(stablePads, stops, claimedBay >= 0 ? 11 : 12, claimedBay)
  for (let i = 0; i < 12; i++) {
    const s = stablePads[i],
      a = fleet[i + motor.capacity]
    if (a === manualCar) continue
    a.live = !!s && Math.abs(s.x - x) < 100 && Math.abs(s.z - z) < 100
    if (a.live && s) {
      a.mph = 0
      a.braking = false
      a.x = s.x
      a.z = s.z
      a.angle = s.angle
      // Reserved drop-off beside the Cascade, on an existing collision-checked bay.
      a.waitingDriver = arrivalPickup && Math.abs(s.x - 96.82) < 0.1 && Math.abs(s.z + 533) < 0.1
    }
  }
  motor.park()
  cut = 0
}
function locate(v: Trip, t: number) {
  const l = v.lane,
    route = l.path
  let pos = (v.phase + t * l.speed) % (2 * l.length)
  const reverse = pos > l.length
  if (reverse) pos = 2 * l.length - pos
  let a = 0,
    b = route.length - 1
  while (b - a > 1) {
    const i = (a + b) >> 1
    if (l.run[i] > pos) b = i
    else a = i
  }
  const u = route[b][0] - route[a][0],
    w = route[b][1] - route[a][1],
    r = (pos - l.run[a]) / (l.run[b] - l.run[a] || 1)
  v.x = route[a][0] + r * u
  v.z = route[a][1] + r * w
  v.angle = Math.atan2(-u, -w) + (reverse ? Math.PI : 0)
  v.rank = (v.x - fx) ** 2 + (v.z - fz) ** 2
}
// Camera distance selects the active neighbours, not their identity. Preserve
// a character's clothes, the colour of each car and the position of parked
// vehicles as long as that trip remains nearby, including across hot-cell changes.
const stableWalk: (Trip | undefined)[] = Array(citizens.length)
function stable<T extends { id: number }>(pool: (T | undefined)[], choices: T[], limit: number, skip = -1) {
  const fresh = new Map<number, T>()
  for (let i = 0; i < limit && i < choices.length; i++) fresh.set(choices[i].id, choices[i])
  for (let i = 0; i < pool.length; i++) {
    const old = pool[i]
    if (old) {
      pool[i] = fresh.get(old.id)
      fresh.delete(old.id)
    }
  }
  let i = 0
  for (const e of fresh.values()) {
    while (i < pool.length && (i === skip || pool[i])) i++
    if (i < pool.length) pool[i++] = e
  }
}
const stablePads: (Pad | undefined)[] = Array(12)
export function animateTraffic(t: number, x = start.x, z = start.z) {
  if ((fx - x) ** 2 + (fz - z) ** 2 > 17 ** 2) rebuild(x, z)
  if (t >= cut || t < cut - 0.52) {
    for (const v of walks) locate(v, t)
    walks.sort((a, b) => a.rank - b.rank)
    stable(stableWalk, walks, citizens.length)
    for (let i = 0; i < citizens.length; i++) {
      const v = stableWalk[i]
      const c = citizens[i]
      c.live = !!v && v.rank < 48 ** 2
      if (!c.live || c.route !== v?.id) {
        c.hit = undefined
        c.fall = 0
      }
      c.route = v?.id
    }
    cut = t + 0.45
  }
  motor.tick(t, x, z, drives)
}
export function animateCrowd(t: number) {
  for (let i = 0; i < citizens.length; i++) {
    const c = citizens[i]
    if (!c.live) continue
    const v = stableWalk[i]!
    locate(v, t)
    c.x = v.x
    c.z = v.z
    c.angle = v.angle
    c.pace = v.lane.speed
    updateTumble(c, t)
  }
}
