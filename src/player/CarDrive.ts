import { intersects, type Pose } from '../world/JunctionTraffic'
import type { Vehicle } from '../world/Kentron'
import type { Pt } from '../world/Map'

const halfLength = 2.27,
  halfWidth = 1.133
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const approach = (n: number, target: number, step: number) => n + clamp(target - n, -step, step)
const wrap = (n: number) => Math.atan2(Math.sin(n), Math.cos(n))
export const parkRange = 2.05
export const exitSpeed = 0.42

export function parkDistance(car: Vehicle, x: number, z: number) {
  const a = Math.sin(car.angle),
    b = Math.cos(car.angle),
    dx = x - car.x,
    dz = z - car.z
  return Math.hypot(
    Math.max(0, Math.abs(dx * b - dz * a) - halfWidth),
    Math.max(0, Math.abs(dx * a + dz * b) - halfLength),
  )
}

export function closestParked(
  vehicles: readonly Vehicle[],
  first: number,
  rider: Pt,
  clear: (car: Vehicle) => boolean,
) {
  let nearest: Vehicle | undefined
  let distance = parkRange
  for (let i = first; i < vehicles.length; i++) {
    const car = vehicles[i]
    if (!car.live || Math.abs(car.mph) > exitSpeed) continue
    if (Math.abs(car.x - rider.x) > 4.7 || Math.abs(car.z - rider.z) > 4.7) continue
    const d = parkDistance(car, rider.x, rider.z)
    if (d >= distance || !clear(car)) continue
    distance = d
    nearest = car
  }
  return nearest
}

// Player and AI share the oriented vehicle footprint. On foot we check
// a small extra buffer for opening doors and immediately resuming skating.
export function exitSpot(car: Vehicle, clear: (x: number, z: number) => boolean): Pt | undefined {
  const a = Math.sin(car.angle),
    b = Math.cos(car.angle)
  // Prefer beside, not in front of the bumper. Reversed chassis positions are
  // handled by the same transform. Never exit through a wall or another car.
  for (const [side, forward] of [
    [-2.05, 0.4],
    [2.05, 0.4],
    [-2.05, -1.05],
    [2.05, -1.05],
    [0, -3.1],
    [0, 3.1],
  ]) {
    const x = car.x + b * side - a * forward
    const z = car.z - a * side - b * forward
    if (clear(x, z)) return { x, z }
  }
}

export type Contact = {
  nx: number
  nz: number
  vehicle?: Vehicle
  prop?: import('../world/Kentron').Decor
}
export type SpaceProbe = (x: number, z: number, radius: number, hit?: Contact) => boolean
export type BreakProp = (prop: import('../world/Kentron').Decor, force: number) => boolean
const zeroContact = (c: Contact) => {
  c.nx = c.nz = 0
  c.vehicle = undefined
  c.prop = undefined
}

export type CarInput = { throttle: number; steer: number; brake: boolean; boost: boolean }

export class CarDrive {
  vehicle?: Vehicle
  speed = 0
  steer = 0
  impact = false
  disabledNow = false
  private lateral = 0
  private cooldown = 0
  private hit: Contact = { nx: 0, nz: 0 }
  private pose: Pose = { x: 0, z: 0, u: 0, v: -1 }
  private body: Pose = { x: 0, z: 0, u: 0, v: -1 }

  get active() {
    return this.vehicle !== undefined
  }
  enter(vehicle: Vehicle) {
    this.vehicle = vehicle
    this.speed = this.steer = this.lateral = this.cooldown = 0
    this.impact = false
    vehicle.mph = 0
    vehicle.braking = true
  }
  leave() {
    if (this.vehicle) {
      this.vehicle.mph = 0
      this.vehicle.braking = false
    }
    this.vehicle = undefined
    this.speed = this.steer = 0
    this.impact = false
  }
  tick(dt: number, input: CarInput, vehicles: readonly Vehicle[], clear: SpaceProbe, breakProp?: BreakProp) {
    const car = this.vehicle
    if (!car) return
    this.impact = this.disabledNow = false
    this.cooldown = Math.max(0, this.cooldown - dt)
    const old = this.speed
    const damage = car.damage ?? 0
    const performance = damage >= 1 ? 0 : damage > 0.62 ? 1 - (damage - 0.62) * 1.65 : 1
    const throttle = performance ? clamp(input.throttle, -1, 1) : 0
    const changingDirection = Math.sign(throttle) * old < -0.08
    const desired =
      throttle >= 0 ? throttle * (input.boost ? 27 : 20.5) * performance : throttle * 6.2 * performance
    this.speed = approach(
      old,
      input.brake || changingDirection ? 0 : desired,
      dt *
        (input.brake
          ? 13.5
          : changingDirection
            ? 9.3
            : Math.abs(throttle) < 0.025
              ? 3
              : input.boost
                ? 8.2
                : 6.1),
    )
    if (Math.abs(this.speed) < 0.045) this.speed = 0
    this.steer = approach(this.steer, clamp(input.steer, -1, 1), dt * 6.7)
    this.lateral *= Math.exp(-dt * (input.brake ? 13 : 3.3))
    if (Math.abs(this.lateral) < 0.045) this.lateral = 0
    const speed = this.speed
    if (speed || this.lateral) {
      // No spinning in place; turning reverses with the wheels in reverse.
      const angle = wrap(
        car.angle -
          (this.steer * Math.sign(speed) * Math.min(1.76, Math.abs(speed) * 0.32) * dt) /
            (1 + Math.max(0, Math.abs(speed) - 8) * 0.04),
      )
      const sin = -Math.sin(angle),
        cos = Math.cos(angle)
      const vx = sin * speed + cos * this.lateral,
        vz = -cos * speed + sin * this.lateral
      const x = car.x + vx * dt,
        z = car.z + vz * dt
      zeroContact(this.hit)
      if (this.isClear(x, z, sin, cos, vehicles, car, clear, this.hit)) {
        car.x = x
        car.z = z
        car.angle = angle
      } else {
        const h = this.hit
        // A boolean-only probe (coverage limit or tests) cannot give a normal.
        // Probe axis motion only on contact and use the blocked axis.
        let nx = h.nx,
          nz = h.nz
        if (!nx && !nz) {
          const xClear = this.isClear(x, car.z, sin, cos, vehicles, car, clear)
          const zClear = this.isClear(car.x, z, sin, cos, vehicles, car, clear)
          const d = Math.hypot(vx, vz) || 1
          nx = zClear && !xClear ? -Math.sign(vx) : xClear && !zClear ? 0 : -vx / d
          nz = xClear && !zClear ? -Math.sign(vz) : zClear && !xClear ? 0 : -vz / d
        }
        const normal = Math.max(0, -(vx * nx + vz * nz))
        const peer = h.vehicle
        const approachSpeed = Math.max(
          0,
          normal + (peer ? peer.mph * (-Math.sin(peer.angle) * nx - Math.cos(peer.angle) * nz) : 0),
        )
        if (h.prop && breakProp?.(h.prop, normal)) {
          this.speed *= 0.89
          this.lateral *= 0.89
          this.impact = true
          if (this.isClear(x, z, sin, cos, vehicles, car, clear)) {
            car.x = x
            car.z = z
            car.angle = angle
          }
        } else {
          // Keep the tangential component. Heavy fixed walls bounce only hard
          // approaches, glances slide and dragging a bumper doesn't rattle.
          const bounce = normal > 2.8 ? (peer ? 0.23 : 0.16) * normal : 0
          // At a sustained shallow scrape the solver runs 120 times a second.
          // Apply scrape friction as a rate, not a full-energy loss each sample.
          const tangential = normal > 2.8 ? (peer ? 0.83 : 0.965) : 1 - dt * (peer ? 1.5 : 0.62)
          const tx = (vx + nx * normal) * tangential + nx * bounce
          const tz = (vz + nz * normal) * tangential + nz * bounce
          // Alternate a shorter sweep and the old, known free heading near corners.
          const oldA = car.angle
          let a = angle,
            s = sin,
            c = cos
          let moved = false
          for (let i = 0; i < 3; i++) {
            if (i === 2) {
              a = oldA
              s = -Math.sin(a)
              c = Math.cos(a)
            }
            const k = i === 0 ? dt : i === 1 ? dt * 0.5 : dt * 0.65
            if (!this.isClear(car.x + tx * k, car.z + tz * k, s, c, vehicles, car, clear)) continue
            car.x += tx * k
            car.z += tz * k
            car.angle = a
            moved = true
            break
          }
          this.speed = moved ? tx * s - tz * c : 0
          this.lateral = moved ? tx * c + tz * s : 0
          if (!this.cooldown && approachSpeed > 3.6) {
            const wear = Math.min(0.56, (approachSpeed - 3.6) ** 1.44 * (peer ? 0.0064 : 0.0082))
            car.damage = Math.min(1, damage + wear)
            const nose = nx * sin - nz * cos
            if (nose < -0.27) car.frontDamage = Math.min(1, (car.frontDamage ?? 0) + wear * 1.6)
            else if (nose > 0.27) car.rearDamage = Math.min(1, (car.rearDamage ?? 0) + wear * 1.6)
            else car.sideDamage = Math.min(1, (car.sideDamage ?? 0) + wear * 2)
            this.cooldown = 0.42
            this.impact = true
            this.disabledNow = damage < 1 && car.damage >= 1
          }
        }
      }
    }
    car.mph = Math.hypot(this.speed, this.lateral)
    car.braking = input.brake || changingDirection || car.mph < 0.08
  }
  hitCrowd(weight: number, side: number) {
    this.speed *= 1 - (0.035 + 0.155 * weight)
    this.lateral += -side * weight * 0.83
    if (this.vehicle) this.vehicle.mph = Math.hypot(this.speed, this.lateral)
  }
  isClear(
    x: number,
    z: number,
    sin: number,
    cos: number,
    vehicles: readonly Vehicle[],
    car: Vehicle | undefined,
    clear: SpaceProbe,
    hit?: Contact,
  ) {
    // Three overlapping circles cover the body, plus small bumper-corner
    // checks so turns cannot thread a diagonal side through a building.
    if (!clear(x, z, 1.13, hit)) return false
    for (let end = -1; end < 2; end += 2) {
      if (!clear(x + end * sin * 1.19, z - end * cos * 1.19, 1.13, hit)) return false
      for (let side = -1; side < 2; side += 2) {
        if (
          !clear(x + end * sin * 2.03 + side * cos * 0.89, z - end * cos * 2.03 + side * sin * 0.89, 0.2, hit)
        )
          return false
      }
    }
    const next = this.pose
    next.x = x
    next.z = z
    next.u = sin
    next.v = -cos
    for (const other of vehicles) {
      if (other === car || !other.live || Math.abs(x - other.x) > 5.55 || Math.abs(z - other.z) > 5.55)
        continue
      const body = this.body
      body.x = other.x
      body.z = other.z
      body.u = -Math.sin(other.angle)
      body.v = -Math.cos(other.angle)
      if (intersects(next, body, 0.05)) {
        if (hit) {
          // The SAT plane of least overlap gives a stable normal on doors and corners.
          let depth = Infinity
          const dx = x - other.x,
            dz = z - other.z
          for (let i = 0; i < 4; i++) {
            const ax = i === 0 ? next.u : i === 1 ? -next.v : i === 2 ? body.u : -body.v
            const az = i === 0 ? next.v : i === 1 ? next.u : i === 2 ? body.v : body.u
            const a =
              halfLength * Math.abs(ax * next.u + az * next.v) +
              halfWidth * Math.abs(ax * next.v - az * next.u)
            const b =
              halfLength * Math.abs(ax * body.u + az * body.v) +
              halfWidth * Math.abs(ax * body.v - az * body.u)
            const overlap = a + b - Math.abs(ax * dx + az * dz)
            if (overlap >= depth) continue
            const sign = Math.sign(ax * dx + az * dz) || 1
            depth = overlap
            hit.nx = sign * ax
            hit.nz = sign * az
          }
          hit.vehicle = other
        }
        return false
      }
    }
    return true
  }
}
