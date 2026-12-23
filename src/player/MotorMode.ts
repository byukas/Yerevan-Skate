import { CarDrive, exitSpot, exitSpeed, parkDistance, type CarInput, type Contact } from './CarDrive'
import {
  blocked,
  claimManualVehicle,
  citizens,
  extent,
  fleet,
  motor,
  grabSpeed,
  nearby,
  releaseManualVehicle,
  resetCrowdHits,
  validMove,
  wallsAt,
  wallContact,
  type Decor,
  type Vehicle,
  type Pad,
} from '../world/Kentron'
import { streetDamage, furnitureBreaks } from '../world/StreetDamage'
import {
  clearDriverExit,
  departingDriver,
  startDriverExit,
  tickDriverExit,
  transferTime,
} from '../world/DepartingDriver'
import type { Pt } from '../world/Map'
import { floorAt } from '../world/Map'
import type { Physics } from './Physics'

// Compact road-furniture cache. Refilled after travelling 8 m, not once per wheel or per map tile.
class RoadSpace {
  private x = Infinity
  private z = Infinity
  private objects: number[] = []
  private props: (Decor | undefined)[] = []
  invalidate() {
    this.x = Infinity
  }
  private add(x: number, z: number, r: number, p?: Decor) {
    this.objects.push(x, z, r)
    this.props.push(p)
  }
  clear = (x: number, z: number, radius: number, hit?: Contact) => {
    if (
      x < extent.left ||
      z < extent.north ||
      x > extent.right ||
      z > extent.south ||
      !validMove(x, z) ||
      floorAt(x, z) > 0.33
    )
      return false
    for (const b of wallsAt(x, z)) {
      const n = wallContact(x, z, b, radius)
      if (!n) continue
      if (hit) {
        const length = Math.hypot(n.x, n.z) || 1
        hit.nx = n.x / length
        hit.nz = n.z / length
      }
      return false
    }
    if (Math.abs(this.x - x) > 8 || Math.abs(this.z - z) > 8) {
      this.objects.length = this.props.length = 0
      this.x = x
      this.z = z
      nearby(x, z, 17, (c) => {
        for (const [u, v] of c.trees) {
          // The market and Cascade sightlines intentionally remove these models.
          if (u > 87 && u < 112 && v < -518 && v > -548) continue
          if (Math.abs(u - 93 + (v + 509) * 0.071) < 2 && v < -505 && v > -680) continue
          if (
            (Math.abs(u - 85) < 50 && Math.abs(v + 131) < 35) ||
            (Math.abs(u + 78) < 5 && v > 579 && v < 682)
          )
            continue
          this.add(u, v, 0.27)
        }
        for (const entry of c.lights) {
          const [u, v, a, , k] = entry
          this.add(u, v, 0.21)
          const dx = -Math.cos(a),
            dz = -Math.sin(a)
          if (k === 1 || k === 3) {
            for (const s of [-1.65, -2.47, -3.27]) this.add(u + dx * s, v + dz * s, 0.42, entry)
          } else {
            const s = k === 2 || k === 4 ? 1.57 : 1.35
            this.add(u + dx * s, v + dz * s, 0.33, furnitureBreaks(k) ? entry : undefined)
          }
        }
      })
    }
    for (let i = 0; i < this.objects.length; i += 3) {
      const a = this.objects[i] - x,
        b = this.objects[i + 1] - z,
        r = radius + this.objects[i + 2]
      if (a * a + b * b >= r * r) continue
      const prop = this.props[i / 3]
      if (prop && streetDamage.isBroken(prop)) continue
      if (hit) {
        const length = Math.hypot(a, b) || 1
        hit.nx = -a / length
        hit.nz = -b / length
        hit.prop = prop
      }
      return false
    }
    return true
  }
}

const noCars: Vehicle[] = []
export class MotorMode {
  readonly drive = new CarDrive()
  readonly space = new RoadSpace()
  handover = 0
  private parking = new WeakMap<Pad, boolean>()
  private baySpace = new RoadSpace()
  invalidate() {
    this.space.invalidate()
    this.baySpace.invalidate()
    this.parking = new WeakMap()
  }
  validBay = (pad: Pad) => {
    let ok = this.parking.get(pad)
    if (ok === undefined) {
      ok = this.drive.isClear(
        pad.x,
        pad.z,
        -Math.sin(pad.angle),
        Math.cos(pad.angle),
        noCars,
        undefined,
        this.baySpace.clear,
      )
      this.parking.set(pad, ok)
    }
    return ok
  }
  private get car() {
    return this.drive.vehicle
  }
  get active() {
    return this.drive.active
  }
  seatFor = (car: Vehicle) =>
    this.drive.isClear(car.x, car.z, -Math.sin(car.angle), Math.cos(car.angle), fleet, car, this.space.clear)
  occupied = (car: Vehicle) => !!car.waitingDriver || motor.isOccupied(car)
  near(p: Physics) {
    if (!p.ground || p.rail || p.y > 0.55) return undefined
    let nearest: Vehicle | undefined,
      distance = 2.05
    for (const car of fleet) {
      if (!car.live || (car.damage ?? 0) >= 1 || Math.abs(car.x - p.x) > 4.6 || Math.abs(car.z - p.z) > 4.6)
        continue
      const active = this.occupied(car)
      if (car.mph > (active ? grabSpeed : exitSpeed) || (active && p.speed > 3.1)) continue
      const d = parkDistance(car, p.x, p.z)
      if (d >= distance || blocked((p.x + car.x) / 2, (p.z + car.z) / 2, 0.16)) continue
      if (!this.seatFor(car) || (active && !this.driverStep(car))) continue
      nearest = car
      distance = d
    }
    return nearest
  }
  private walkSpace(car: Vehicle, x: number, z: number) {
    if (!this.space.clear(x, z, 0.46)) return false
    for (const other of fleet)
      if (other !== car && other.live && parkDistance(other, x, z) < 0.58) return false
    for (const h of citizens) if (h.live && (x - h.x) ** 2 + (z - h.z) ** 2 < 0.73 ** 2) return false
    return true
  }
  private driverStep(car: Vehicle): { side: number; step: Pt; away: Pt } | undefined {
    const sin = Math.sin(car.angle),
      cos = Math.cos(car.angle)
    for (const side of [-1, 1]) {
      const x = car.x + side * 2.07 * cos,
        z = car.z - side * 2.07 * sin
      if (!this.walkSpace(car, x, z)) continue
      for (const [out, along] of [
        [2.5, 1.7],
        [1.6, -2.2],
        [0.35, 2.75],
        [0.35, -2.4],
        [0.7, 0],
      ]) {
        const u = side * out * cos - along * sin,
          v = -side * out * sin - along * cos
        if (!this.walkSpace(car, x + u, z + v) || !this.walkSpace(car, x + 0.5 * u, z + 0.5 * v)) continue
        return { side, step: { x, z }, away: { x: x + u, z: z + v } }
      }
    }
    return undefined
  }
  // A title-screen shortcut uses an actual available parking bay, never a second spawned vehicle.
  starter(p: Physics) {
    const choices = fleet
      .slice(motor.capacity)
      .filter((c) => c.live && this.seatFor(c))
      .sort((a, b) => parkDistance(a, p.x, p.z) - parkDistance(b, p.x, p.z))
    // Leave a clear first few metres wherever possible.
    return (
      choices.find((c) => {
        const s = -Math.sin(c.angle),
          j = Math.cos(c.angle)
        return [1, 3, 5].every((d) =>
          this.drive.isClear(c.x + s * d, c.z - j * d, s, j, fleet, c, this.space.clear),
        )
      }) ?? choices[0]
    )
  }
  private sync(p: Physics) {
    const c = this.car!
    p.x = c.x
    p.z = c.z
    p.a = -c.angle
    p.speed = Math.abs(this.drive.speed)
    p.steer = this.drive.steer
  }
  enter(p: Physics, car: Vehicle) {
    const occupied = this.occupied(car)
    const departure = occupied ? this.driverStep(car) : undefined
    if (
      (occupied && (!departure || car.mph > grabSpeed || p.speed > 3.1 || !this.seatFor(car))) ||
      !claimManualVehicle(car)
    )
      return false
    if (departure) {
      this.handover = transferTime
      startDriverExit(car, departure.side, departure.step, departure.away)
    }
    p.bank()
    p.respawn(car.x, car.z, -car.angle)
    this.drive.enter(car)
    this.sync(p)
    return true
  }
  tick(p: Physics, input: CarInput, dt: number) {
    if (this.handover > 0) this.handover = Math.max(0, this.handover - dt)
    else this.drive.tick(dt, input, fleet, this.space.clear, streetDamage.strike)
    this.sync(p)
  }
  tickScene(dt: number) {
    tickDriverExit(dt)
  }
  exit(p: Physics): 'moving' | 'blocked' | 'wait' | 'ok' {
    const c = this.car
    if (!c) return 'ok'
    if (this.handover > 0) return 'wait'
    if (c.mph > exitSpeed) return 'moving'
    const spot = exitSpot(c, (x, z) => {
      return (
        this.walkSpace(c, x, z) &&
        !(departingDriver.live && (x - departingDriver.x) ** 2 + (z - departingDriver.z) ** 2 < 0.77 ** 2)
      )
    })
    if (!spot) return 'blocked'
    p.respawn(spot.x, spot.z, -c.angle)
    this.drive.leave()
    // Keep the last car reserved at its real position, so it can be re-entered.
    return 'ok'
  }
  reset() {
    clearDriverExit()
    this.handover = 0
    this.drive.leave()
    releaseManualVehicle()
    this.space.invalidate()
    streetDamage.reset()
    resetCrowdHits()
  }
}
