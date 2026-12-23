import type { Lane, Vehicle } from './Kentron'

// A car's visible envelope includes wheel rims, door mirrors and both bumpers.
// The extra margin covers slope tilt and a tick's interpolation. All motion is
// committed against the same envelope; there is no overlap-then-hide pass.
export type Pose = { x: number; z: number; u: number; v: number }
const halfLength = 2.27,
  halfWidth = 1.133
const square = (n: number) => n * n
export function intersects(a: Pose, b: Pose, guard = 0) {
  const x = a.x - b.x,
    z = a.z - b.z
  if (Math.abs(x) > 5.55 || Math.abs(z) > 5.55 || x * x + z * z > 31) return false
  const cos = Math.abs(a.u * b.u + a.v * b.v),
    sin = Math.abs(a.u * b.v - a.v * b.u)
  const len = halfLength * (1 + cos) + halfWidth * sin + guard
  const width = halfWidth * (1 + cos) + halfLength * sin + guard
  return (
    Math.abs(x * a.u + z * a.v) < len &&
    Math.abs(x * a.v - z * a.u) < width &&
    Math.abs(x * b.u + z * b.v) < len &&
    Math.abs(x * b.v - z * b.u) < width
  )
}
const empty = (): Pose => ({ x: 0, z: 0, u: 0, v: 1 })
function locate(l: Lane, s: number, p: Pose) {
  let a = 0,
    b = l.path.length - 1
  while (b - a > 1) {
    const i = (a + b) >> 1
    if (l.run[i] > s) b = i
    else a = i
  }
  const r = (s - l.run[a]) / (l.run[b] - l.run[a] || 1)
  const i = l.path[a],
    j = l.path[b]
  p.x = i[0] + (j[0] - i[0]) * r
  p.z = i[1] + (j[1] - i[1]) * r
}
const before = empty(),
  after = empty()
// Body yaw spans the wheelbase, not the instantaneous direction of a
// short survey segment. This prevents the tail snapping into a neighbour.
export function poseAt(lane: Lane, s: number, p: Pose) {
  locate(lane, s, p)
  locate(lane, Math.max(0, s - 1.48), before)
  locate(lane, Math.min(lane.length, s + 1.48), after)
  const u = after.x - before.x,
    v = after.z - before.z,
    d = Math.sqrt(u * u + v * v) || 1
  p.u = u / d
  p.v = v / d
  return p
}
const span = 0.875,
  count = 20
type Driver = {
  car: Vehicle
  lane: Lane
  cursor: number
  key: number
  speed: number
  target: number
  pose: Pose
  hold: number
  samples: Pose[]
  n: number
  zone: number
  line: number
  grant: number
  wait: number
  reserved: number
  serial: number
}
const emptyLane: Lane = { id: -1, path: [], run: [], speed: 0, length: 0, phase: 0, gap: 0 }
function driver(car: Vehicle): Driver {
  return {
    car,
    pose: empty(),
    hold: Infinity,
    key: -1,
    lane: emptyLane,
    cursor: 0,
    speed: 0,
    target: 0,
    samples: Array.from({ length: count + 1 }, empty),
    n: 0,
    zone: -1,
    line: 0,
    grant: -1,
    wait: 0,
    reserved: -1,
    serial: 0,
  }
}
type Entry = { rank: number; lane: Lane; cursor: number; key: number }
function write(d: Driver) {
  const car = d.car
  car.x = d.pose.x
  car.z = d.pose.z
  car.mph = d.speed
  car.braking = d.target < d.speed - 0.18 || d.speed < 0.5
  car.angle = Math.atan2(-d.pose.u, -d.pose.v)
}

function approach(follower: Driver, leader: Driver, distance: number) {
  const gap = distance - 2 * halfLength
  // Brake for the actual leader, retain a standstill gap and a time headway.
  const target = leader.speed + (gap - 1.28 - follower.speed * 0.93) * 0.91
  const stop = Math.sqrt(Math.max(0, square(leader.speed) + 8.3 * (gap - 1.5)))
  follower.target = Math.min(follower.target, Math.max(0, target), stop)
}
function yieldTo(follower: Driver, other: Driver, first: number) {
  const free = Math.max(0, first * span - 2.21)
  follower.hold = Math.min(follower.hold, follower.cursor + Math.max(0, first * span - 1.42))
  const safe = free > 0 ? Math.sqrt(2 * 3.4 * free) : 0
  if (safe < follower.target) {
    follower.target = safe
    follower.reserved = other.serial
  }
}
function conflict(a: Driver, b: Driver) {
  const dx = b.pose.x - a.pose.x,
    dz = b.pose.z - a.pose.z
  if (dx * dx + dz * dz > 39 * 39) return
  if (a.lane.id === b.lane.id && Math.abs(a.cursor - b.cursor) < 36) {
    if (a.cursor < b.cursor) approach(a, b, b.cursor - a.cursor)
    else approach(b, a, a.cursor - b.cursor)
    return
  }
  // Occupied space outranks a future arrival. Use projected path envelopes
  // (not static road IDs) so splits, merges and curved junctions work as well.
  let ai = 99,
    bi = 99
  const pa = a.samples,
    pb = b.samples
  for (let i = 0; i <= a.n; i++)
    for (let j = 0; j <= b.n; j++) {
      if (i >= ai && j >= bi) break
      if (intersects(pa[i], pb[j], 0.195)) {
        if (i < ai) ai = i
        if (j < bi) bi = j
      }
    }
  if (ai === 99) return
  // A car already in the box gets to finish crossing. Otherwise hold the
  // previous grant until its tail has cleared, then yield to the earlier
  // arrival. Ties favour a waiting driver and finally stable serial order.
  let aFirst: boolean
  if (a.zone >= 0 && a.zone === b.zone && a.grant !== b.grant) aFirst = a.grant === a.zone
  else if (ai === 0 || bi === 0) aFirst = ai === 0
  else if (a.reserved === b.serial || b.reserved === a.serial) aFirst = b.reserved === a.serial
  else {
    const ta = (ai * span) / Math.max(a.speed, a.lane.speed * 0.63) - Math.min(0.7, a.wait * 0.27)
    const tb = (bi * span) / Math.max(b.speed, b.lane.speed * 0.63) - Math.min(0.7, b.wait * 0.27)
    aFirst = Math.abs(ta - tb) < 0.11 ? a.serial < b.serial : ta < tb
  }
  if (aFirst) yieldTo(b, a, bi)
  else yieldTo(a, b, ai)
}

/** Local car following on pre-baked directed OSM paths. All path samples are
 * pooled. Only the nearest 14 drivers and 12 parking bays reach the control
 * pass; 12Hz planning is separate from 120Hz skater / sub-stepped traffic. */
export class JunctionTraffic {
  private readonly slots: Driver[]
  private readonly proposed = empty()
  private readonly garages: Pose[] = []
  private manualCar?: Vehicle
  private readonly manualPose = empty()
  private readonly entries: Entry[] = []
  private time = NaN
  private planIn = 0
  private nextEntry = 0
  private serial = 0
  private lastX = Infinity
  private lastZ = Infinity
  // Exposed for deterministic replays using the exact game code.
  readonly stats = { born: 0, left: 0, braked: 0, stops: 0, progress: 0, limitWait: 0 }
  constructor(
    readonly fleet: Vehicle[],
    readonly capacity = 14,
  ) {
    this.slots = fleet.slice(0, capacity).map(driver)
  }
  isOccupied(car: Vehicle) {
    if (!car.live || this.manualCar === car) return false
    return this.slots.some((d) => d.car === car)
  }
  private occupied(d: Driver) {
    return d.car !== this.manualCar && d.car.live
  }
  reset() {
    this.time = NaN
    this.nextEntry = 0
    this.planIn = 0
    this.serial = 0
    for (const d of this.slots) {
      if (d.car === this.manualCar) continue
      d.car.live = false
      d.car.mph = 0
      d.car.braking = false
    }
  }
  setManualCar(car: Vehicle | undefined) {
    this.manualCar = car
    this.planIn = 0
    this.syncManual()
  }
  private syncManual() {
    if (!this.manualCar?.live) return
    const c = this.manualCar
    this.manualPose.x = c.x
    this.manualPose.z = c.z
    this.manualPose.u = -Math.sin(c.angle)
    this.manualPose.v = -Math.cos(c.angle)
  }
  park() {
    this.syncManual()
    this.garages.length = 0
    for (let i = this.capacity; i < this.fleet.length; i++) {
      const c = this.fleet[i]
      if (!c.live || c === this.manualCar) continue
      const body = { x: c.x, z: c.z, u: -Math.sin(c.angle), v: -Math.cos(c.angle) }
      if (this.blocked(body)) c.live = false
      else this.garages.push(body)
    }
  }
  private blocked(p: Pose, ignore?: Driver) {
    if (this.manualCar?.live && intersects(p, this.manualPose)) return true
    for (const h of this.garages) if (intersects(p, h)) return true
    for (const d of this.slots) if (d !== ignore && this.occupied(d) && intersects(p, d.pose)) return true
    return false
  }
  private clearApproach(e: Entry, d: Driver) {
    // Flow can enter at the edge of the active disk in the middle of a
    // junction. Do not put a new driver in the braking path of a committed one.
    const predicted = empty()
    for (const q of this.slots) {
      if (!this.occupied(q)) continue
      const distance = square(q.pose.x - d.pose.x) + square(q.pose.z - d.pose.z)
      if (distance < 7.15 ** 2) return false
      if (distance > 23 ** 2) continue
      const length = 3.3 + e.lane.speed ** 2 / 9
      const ahead = 3.3 + q.speed ** 2 / 9
      for (let m = 0; m <= length; m += 1.3) {
        const sample = poseAt(e.lane, Math.min(e.cursor + m, e.lane.length), this.proposed)
        for (let n = 0; n <= ahead; n += 1.3) {
          poseAt(q.lane, Math.min(q.cursor + n, q.lane.length), predicted)
          if (intersects(sample, predicted, 0.29)) return false
        }
      }
    }
    return true
  }
  private spawn(t: number, x: number, z: number, lanes: Lane[], cold: boolean) {
    const available = this.entries
    available.length = 0
    // Seed only on initial entry. Subsequently admit at real lane entrances
    // or beyond the draw radius. A blocked entry waits, never pushes a car.
    for (const lane of lanes) {
      const n = Math.max(1, Math.floor(lane.length / lane.gap)),
        step = lane.length / n
      const first = (lane.phase + t * lane.speed) % lane.length
      for (let j = 0; j < n; j++) {
        const s = (first + j * step) % lane.length
        locate(lane, s, this.proposed)
        const rank = square(this.proposed.x - x) + square(this.proposed.z - z)
        if (rank > 94 ** 2 || (!cold && rank < 74 ** 2 && (s > lane.speed * 0.4 || rank < 7 ** 2))) continue
        if (rank < 3 ** 2) continue
        available.push({ rank, lane, cursor: s, key: lane.id * 4096 + j })
      }
    }
    available.sort((a, b) => a.rank - b.rank || a.key - b.key)
    for (const e of available) {
      const d = this.slots.find((q) => q.car !== this.manualCar && !q.car.live)
      if (!d) break
      if (
        this.slots.some(
          (q) =>
            this.occupied(q) &&
            (q.key === e.key ||
              (q.lane.id === e.lane.id && Math.abs(q.cursor - e.cursor) < Math.max(11, e.lane.speed * 1.92))),
        )
      )
        continue
      poseAt(e.lane, e.cursor, d.pose)
      if (this.blocked(d.pose)) continue
      if (!this.clearApproach(e, d)) continue
      if (
        e.lane.locks?.some(
          ([id, start, end]) =>
            e.cursor >= start - 3 &&
            e.cursor < end &&
            this.slots.some(
              (q) =>
                this.occupied(q) &&
                q.lane.locks?.some(([other, s, f]) => id === other && q.cursor > s - 11 && q.cursor < f),
            ),
        )
      )
        continue
      d.zone = d.grant = -1
      d.key = e.key
      d.lane = e.lane
      d.cursor = e.cursor
      d.speed = e.lane.speed
      d.target = d.speed
      d.wait = 0
      d.reserved = -1
      d.serial = ++this.serial
      d.car.live = true
      this.stats.born++
      this.planIn = 0
      write(d)
    }
  }
  private book() {
    // A compound junction is a single resource even if OSM supplies three
    // consecutive crossings 6 m apart. Never queue on the little island in
    // between them. A stopped car at the line has priority on the next grant.
    for (const d of this.slots) {
      if (!this.occupied(d)) continue
      d.zone = -1
      for (const lock of d.lane.locks ?? []) {
        if (lock[2] < d.cursor) continue
        if (lock[1] - d.cursor > 13.2) break
        d.zone = lock[0]
        d.line = lock[1] - d.cursor
        break
      }
    }
    for (const d of this.slots) {
      if (!this.occupied(d) || d.zone < 0) continue
      let winner = d
      let time = Infinity
      for (const e of this.slots) {
        if (!this.occupied(e) || e.zone !== d.zone) continue
        const eta =
          e.line < 0
            ? -500 + e.line
            : e.grant === d.zone
              ? -100
              : e.line / Math.max(3.5, e.speed) - e.wait * 0.42
        if (eta < time) {
          winner = e
          time = eta
        }
      }
      d.grant = winner === d ? d.zone : -1
      if (winner !== d) {
        d.target = Math.min(d.target, Math.sqrt(6.6 * Math.max(0, d.line - 0.55)))
        d.hold = Math.min(d.hold, d.cursor + Math.max(0, d.line - 0.18))
      }
    }
  }
  private plan() {
    for (const d of this.slots) {
      if (!this.occupied(d)) continue
      d.target = d.lane.speed
      d.hold = Infinity
      d.n = Math.min(count, Math.ceil((d.lane.length - d.cursor) / span))
      for (let j = 0; j <= d.n; j++)
        poseAt(d.lane, Math.min(d.lane.length, d.cursor + j * span), d.samples[j])
      for (const parked of this.garages) {
        if (Math.abs(d.pose.x - parked.x) > 23 || Math.abs(d.pose.z - parked.z) > 23) continue
        for (let j = 1; j <= d.n; j++)
          if (intersects(parked, d.samples[j])) {
            d.target = Math.min(d.target, Math.sqrt(7.2 * Math.max(0, j * span - 2.1)))
            break
          }
      }
      if (
        this.manualCar?.live &&
        Math.abs(d.pose.x - this.manualPose.x) <= 23 &&
        Math.abs(d.pose.z - this.manualPose.z) <= 23
      ) {
        for (let j = 1; j <= d.n; j++)
          if (intersects(this.manualPose, d.samples[j])) {
            d.target = Math.min(d.target, Math.sqrt(7.2 * Math.max(0, j * span - 2.1)))
            break
          }
      }
    }
    this.book()
    for (let i = 0; i < this.slots.length; i++) {
      const a = this.slots[i]
      if (!this.occupied(a)) continue
      for (let j = i + 1; j < this.slots.length; j++) {
        const b = this.slots[j]
        if (this.occupied(b)) conflict(a, b)
      }
    }
    for (const d of this.slots)
      if (this.occupied(d)) {
        if (d.target === d.lane.speed) d.reserved = -1
        if (d.target < d.speed - 0.25) this.stats.braked++
      }
  }
  private advance(dt: number, x: number, z: number) {
    this.planIn -= dt
    if (this.planIn <= 0) {
      this.plan()
      this.planIn += 1 / 12
    }
    for (const d of this.slots) {
      if (!this.occupied(d)) continue
      const v = d.speed + Math.max(-5.6 * dt, Math.min(2.55 * dt, d.target - d.speed))
      const s = Math.min(d.hold, d.cursor + (v + d.speed) * 0.5 * dt)
      if (s >= d.lane.length || square(d.pose.x - x) + square(d.pose.z - z) > 100 ** 2) {
        d.car.live = false
        d.car.mph = 0
        this.stats.left++
        continue
      }
      if (s > d.cursor && !this.blocked(poseAt(d.lane, s, this.proposed), d)) {
        const p = this.proposed
        d.pose.x = p.x
        d.pose.z = p.z
        d.pose.u = p.u
        d.pose.v = p.v
        this.stats.progress += s - d.cursor
        d.cursor = s
        d.speed = v
      } else d.speed = 0
      if (d.speed < 0.22) {
        if (!d.wait) this.stats.stops++
        d.wait += dt
        this.stats.limitWait = Math.max(this.stats.limitWait, d.wait)
      } else d.wait = 0
      write(d)
    }
  }
  tick(t: number, x: number, z: number, lanes: Lane[]) {
    this.syncManual()
    const cold =
      !Number.isFinite(this.time) ||
      t < this.time - 0.025 ||
      t - this.time > 1.25 ||
      square(x - this.lastX) + square(z - this.lastZ) > 105 ** 2
    if (cold) this.reset()
    this.lastX = x
    this.lastZ = z
    if (cold || t >= this.nextEntry) {
      this.spawn(t, x, z, lanes, cold)
      this.nextEntry = t + 0.34
    }
    let elapsed = cold ? 0 : t - this.time
    this.time = t
    while (elapsed > 1e-7) {
      const dt = Math.min(elapsed, 1 / 48)
      this.advance(dt, x, z)
      elapsed -= dt
    }
  }
}
