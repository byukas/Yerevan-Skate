import { Boundary } from './Boundary'
import { landingRadius, safeLanding } from './SafeTravel'
import {
  atlas,
  core,
  extendMap,
  grid,
  indexCells,
  refreshTraffic,
  regions,
  withinCore,
  type Cell,
  type Kentron,
  type Road,
  type XY,
} from './Kentron'
import { inflate } from './Venues'
import type { CityActions, TravelSpot } from '../ui/PlacesMap'

export type District = { name: string; x: number; z: number; a?: number; road?: string }
export type Manifest = {
  tile: number
  tiles: XY[]
  bounds: [number, number, number, number]
  polygons: XY[][][]
  districts: District[]
  directory?: boolean
  trimCars?: Record<string, XY[]>
  omit?: Partial<Record<'furniture' | 'parked' | 'edges' | 'walks' | 'cars', number[]>>
}
type Reader = (file: string) => Promise<Uint8Array<ArrayBuffer>>
type Mounted = { data: Kentron; replaced: Map<number, Cell | undefined> }
type RenderHooks = {
  invalidate: (x: number, z: number, size: number) => void
  notice: (message: string) => void
  expand?: () => void
}
const noOp = () => {}
const none: RenderHooks = { invalidate: noOp, notice: noOp }
const unavailable = 'Не удалось загрузить квартал. Проверь соединение и выбери точку ещё раз.'
const outer = 'Точка вне границ Еревана.'
const key = (i: number, j: number) => i + 4096 * j
const maxMounted = 14,
  maxRaw = 20,
  advance = 350
const fetchCity: Reader = async (file) => {
  const abort = new AbortController(),
    timeout = setTimeout(() => abort.abort(), 12000)
  try {
    const res = await fetch(import.meta.env.BASE_URL + 'city/' + file, { signal: abort.signal })
    if (!res.ok) throw Error(unavailable)
    return new Uint8Array(await res.arrayBuffer())
  } finally {
    clearTimeout(timeout)
  }
}
function tileIsValid(data: Kentron, x: number, z: number, size: number) {
  const { dem } = data
  return (
    data.x0 === x &&
    data.z0 === z &&
    dem.step === 20 &&
    dem.columns === 1 + size / dem.step &&
    dem.rows === 1 + size / dem.step &&
    dem.heights.length === dem.columns * dem.rows &&
    dem.heights.every(Number.isFinite) &&
    [
      'trees',
      'crossings',
      'edges',
      'quiet',
      'parked',
      'furniture',
      'walks',
      'cars',
      'buildings',
      'roads',
      'locks',
    ].every((k) => Array.isArray(data[k as keyof Kentron]))
  )
}
const merge = (a: Cell, b: Cell): Cell => ({
  x: a.x,
  z: a.z,
  walls: a.walls.concat(b.walls),
  strips: a.strips.concat(b.strips),
  crossings: a.crossings.concat(b.crossings),
  edges: a.edges.concat(b.edges),
  trees: a.trees.concat(b.trees),
  lights: a.lights.concat(b.lights),
  drives: a.drives.concat(b.drives),
  walks: a.walks.concat(b.walks),
  parked: a.parked.concat(b.parked),
})

// Files overlap at their borders (a footprint, route or road crossing a seam
// is present in each affected file). A 32 m cell, however, has a single owner.
// 800 is an exact multiple of 32 and 20, so no clipping of building rings,
// level changes or duplicate parked vehicles at the junction is needed.
export class CityStream {
  readonly boundary: Boundary
  readonly known = new Map<number, XY>()
  private raw = new Map<number, Kentron>()
  private inFlight = new Map<number, Promise<Kentron>>()
  private mounted = new Map<number, Mounted>()
  private overview?: Promise<Road[]>
  private protect = new Set<number>()
  private selected = new Set<number>()
  private destination?: TravelSpot
  private x = Infinity
  private z = Infinity
  private retry = Infinity
  private warning = -Infinity
  private generation = 0
  private intent = 0
  private message = ''
  constructor(
    readonly manifest: Manifest,
    private read: Reader = fetchCity,
    private hooks: RenderHooks = none,
  ) {
    const { tile, polygons, bounds, tiles } = manifest
    if (tile !== 800 || tile % grid || bounds.length !== 4 || !bounds.every(Number.isFinite) || !tiles.length)
      throw Error('Неизвестный формат районов')
    this.boundary = new Boundary(polygons)
    for (const [i, j] of tiles) this.known.set(key(i, j), [i, j])
    if (manifest.omit) this.seam(manifest.omit)
    extendMap(this, bounds)
  }
  static async open(hooks: RenderHooks = none, reader: Reader = fetchCity) {
    const manifest = await inflate<Manifest>(await reader('index.json'))
    return new CityStream(manifest, reader, hooks)
  }
  // Preserve the old file verbatim, but omit the handful of core fixtures
  // whose clearance is disproved by a newly surveyed road crossing its edge.
  // Only the spatial index changes; an evicted tile restores this clean copy.
  private seam(omit: NonNullable<Manifest['omit']>) {
    const furniture = new Set(omit.furniture?.map((i) => atlas.furniture[i]))
    const parked = new Set(omit.parked),
      edges = new Set(omit.edges),
      walks = new Set(omit.walks),
      cars = new Set(omit.cars)
    const trim = this.manifest.trimCars ?? {}
    const done = new Set<number>()
    for (const c of regions.values()) {
      // A few old routes end inside newly mapped walls. Replace only their
      // tails, keeping the same driver identity and the original car table.
      for (const lane of c.drives) {
        const path = trim[lane.id]
        if (!path || done.has(lane.id)) continue
        if (lane.locks?.length || path.length < 2) throw Error('Некорректный стык маршрута')
        done.add(lane.id)
        const run = [0]
        for (let i = 1; i < path.length; i++)
          run.push(run[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]))
        lane.path = path
        lane.run = run
        lane.length = run[run.length - 1]
      }
      if (c.lights.length) c.lights = c.lights.filter((o) => !furniture.has(o))
      if (c.parked.length) c.parked = c.parked.filter((o) => !parked.has(o.id))
      if (c.edges.length) c.edges = c.edges.filter((o) => !edges.has(o[5] ?? -1))
      if (c.walks.length) c.walks = c.walks.filter((o) => !walks.has(o.id))
      if (c.drives.length) c.drives = c.drives.filter((o) => !cars.has(o.id))
    }
    refreshTraffic()
  }
  refreshShops() {
    for (const { data } of this.mounted.values()) this.hooks.invalidate(data.x0, data.z0, this.manifest.tile)
  }
  get resident() {
    return this.mounted.size
  }
  get cached() {
    return this.raw.size
  }
  get pending() {
    return this.inFlight.size
  }
  inside = (x: number, z: number) => this.boundary.contains(x, z)
  private id(x: number, z: number) {
    const s = this.manifest.tile
    return key(Math.floor(x / s), Math.floor(z / s))
  }
  terrain(x: number, z: number) {
    const id = this.id(x, z)
    const direct = this.mounted.get(id)?.data
    if (direct) return direct
    // Non-playable space glimpsed outside the border can still contain a
    // corner of a triangle or building. Use the closest loaded DEM edge.
    const s = this.manifest.tile
    let best = Infinity,
      picked: Kentron | undefined
    for (const { data } of this.mounted.values()) {
      const d =
        Math.max(0, data.x0 - x, x - data.x0 - s) ** 2 + Math.max(0, data.z0 - z, z - data.z0 - s) ** 2
      if (d < best) {
        best = d
        picked = data
      }
    }
    return picked
  }
  private ready = (x: number, z: number) =>
    this.inside(x, z) && (withinCore(x, z) || this.mounted.has(this.id(x, z)))
  rideable = (x: number, z: number) => {
    if (!this.inside(x, z)) {
      this.message = 'Граница Еревана • поверни или открой карту B'
      return false
    }
    if (!withinCore(x, z) && !this.mounted.has(this.id(x, z))) {
      this.message = this.inFlight.size
        ? 'Загружаем квартал…'
        : 'Квартал не загружен • повтор через несколько секунд'
      return false
    }
    return true
  }
  private keys(x: number, z: number, w: number, h = w) {
    const list: number[] = []
    // Avoid even an empty chunk fetch when the complete view is in 2.7.
    if (
      x - w > core.left + 12 &&
      x + w < core.right - 12 &&
      z - h > core.north + 12 &&
      z + h < core.south - 12
    )
      return list
    const s = this.manifest.tile
    for (let j = Math.floor((z - h) / s); j <= Math.floor((z + h) / s); j++)
      for (let i = Math.floor((x - w) / s); i <= Math.floor((x + w) / s); i++) {
        const k = key(i, j)
        if (this.known.has(k)) list.push(k)
      }
    return list
  }
  private fetchTile(k: number): Promise<Kentron> {
    const entry = this.mounted.get(k)?.data ?? this.raw.get(k)
    if (entry) return Promise.resolve(entry)
    const pending = this.inFlight.get(k)
    if (pending) return pending
    const [i, j] = this.known.get(k)!
    const job = this.read(i + '_' + j + '.json.gz')
      .then((bytes) => inflate<Kentron>(bytes))
      .then((data) => {
        const size = this.manifest.tile
        if (!tileIsValid(data, i * size, j * size, size)) throw Error(unavailable)
        this.raw.set(k, data)
        while (this.raw.size > maxRaw) this.raw.delete(this.raw.keys().next().value!)
        return data
      })
      .catch(() => {
        throw Error(unavailable)
      })
      .finally(() => {
        this.inFlight.delete(k)
      })
    this.inFlight.set(k, job)
    return job
  }
  private mount(k: number, data: Kentron) {
    const entry = this.mounted.get(k)
    if (entry) {
      this.mounted.delete(k)
      this.mounted.set(k, entry)
      return
    }
    const cells = new Map<number, Cell>()
    indexCells(data, cells)
    const replaced = new Map<number, Cell | undefined>()
    for (const [index, c] of cells) {
      if (this.id(c.x, c.z) !== k) continue
      const old = regions.get(index)
      replaced.set(index, old)
      regions.set(index, old ? merge(old, c) : c)
    }
    this.mounted.set(k, { data, replaced })
    this.hooks.invalidate(data.x0, data.z0, this.manifest.tile)
    refreshTraffic()
  }
  private trim() {
    if (this.mounted.size <= maxMounted) return
    for (const [k, page] of this.mounted) {
      if (this.mounted.size <= maxMounted) return
      if (this.protect.has(k) || this.selected.has(k)) continue
      for (const [i, c] of page.replaced)
        if (c) regions.set(i, c)
        else regions.delete(i)
      this.mounted.delete(k)
      this.hooks.invalidate(page.data.x0, page.data.z0, this.manifest.tile)
    }
  }
  // One call per displayed frame. At top speed the furthest visible 3D
  // geometry normally has ten seconds of download headroom. No fetch, JSON
  // decode or indexing in Physics.tick's 120 Hz loop.
  update(x: number, z: number, now: number) {
    if (this.message) {
      if (now - this.warning > 2700) {
        this.hooks.notice(this.message)
        this.warning = now
      }
      this.message = ''
    }
    if (now < this.retry && (x - this.x) ** 2 + (z - this.z) ** 2 < 36 ** 2) return
    this.x = x
    this.z = z
    this.retry = Infinity
    const turn = ++this.generation
    const list = this.keys(x, z, advance)
    this.protect = new Set(list)
    if (list.length) this.hooks.expand?.()
    for (const k of list) {
      if (this.mounted.has(k)) continue
      void this.fetchTile(k)
        .then((data) => {
          if (turn !== this.generation && !this.protect.has(k)) return
          if (!this.mounted.has(k)) {
            this.mount(k, data)
            this.trim()
          }
        })
        .catch(() => {
          if (this.protect.has(k)) {
            this.retry = performance.now() + 5000
            this.message = 'Не удалось загрузить соседний квартал • пробуем ещё раз'
          }
        })
    }
  }
  // A teleport is two-phase. A cancelled, stale or failed preparation cannot
  // change player/camera state, grant quest progress or evict the current ride.
  async prepare(x: number, z: number): Promise<TravelSpot> {
    this.cancel()
    const request = this.intent
    if (!this.inside(x, z)) throw Error(outer)
    const ids = this.keys(x, z, advance + landingRadius)
    if (!withinCore(x, z) && !this.known.has(this.id(x, z))) throw Error(unavailable)
    const tiles = await Promise.all(ids.map((k) => this.fetchTile(k)))
    if (request !== this.intent) throw Error('Уже выбрана другая точка.')
    this.selected = new Set(ids)
    for (let i = 0; i < ids.length; i++) this.mount(ids[i], tiles[i])
    this.trim()
    const spot = safeLanding(x, z, this.ready)
    this.destination = spot
    return spot
  }
  cancel() {
    this.intent++
    this.destination = undefined
    this.selected.clear()
    this.trim()
  }
  accept(spot: TravelSpot) {
    if (this.destination !== spot || !this.ready(spot.x, spot.z)) return false
    this.protect = this.selected
    this.selected = new Set()
    this.destination = undefined
    this.x = this.z = Infinity
    this.generation++
    this.message = ''
    this.trim()
    return true
  }
  async roads(x: number, z: number, w: number, h: number, zoom: number): Promise<Road[]> {
    if (!Number.isFinite(x + z + w + h + zoom) || w <= 0 || h <= 0) return []
    const ids = zoom >= 0.62 && Math.max(w, h) <= 1100 ? this.keys(x, z, w + 15, h + 15) : undefined
    const all: Road[][] = []
    if (ids && ids.length <= 9) {
      const data = await Promise.all(ids.map((k) => this.fetchTile(k)))
      all.push(...data.map((tile) => tile.roads))
    } else {
      this.overview ??= this.read('overview.json.gz')
        .then((bytes) => inflate<Road[]>(bytes))
        .catch(() => {
          this.overview = undefined
          throw Error(unavailable)
        })
      all.push(await this.overview)
    }
    if (
      x + w >= core.left - 25 &&
      x - w <= core.right + 25 &&
      z + h >= core.north - 25 &&
      z - h <= core.south + 25
    )
      all.unshift(atlas.roads)
    const found = new Map<string, Road>()
    for (const roads of all)
      for (const road of roads) {
        const [id, , , path] = road
        if (found.has(id)) continue
        for (let i = 1; i < path.length; i++) {
          const [a, b] = path[i - 1],
            [u, v] = path[i]
          if (
            Math.max(a, u) < x - w - 18 ||
            Math.min(a, u) > x + w + 18 ||
            Math.max(b, v) < z - h - 18 ||
            Math.min(b, v) > z + h + 18
          )
            continue
          found.set(id, road)
          break
        }
      }
    return [...found.values()]
  }
  actions(travel: (spot: TravelSpot) => void): CityActions {
    return {
      polygons: this.manifest.polygons,
      districts: this.manifest.districts,
      inside: this.inside,
      roads: this.roads.bind(this),
      prepare: this.prepare.bind(this),
      travel,
    }
  }
}
