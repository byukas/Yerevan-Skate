import * as T from 'three'
import { clamp } from '../world/Map'
import { station } from '../world/South'
import { blocked, wallsAt, surfaceY, wallContact } from '../world/Kentron'
import type { Aim } from './MouseDrive'
import type { Physics } from './Physics'
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
const want = new T.Vector3(),
  look = new T.Vector3(),
  ahead = new T.Vector3(),
  probe = { x: 0, z: 0 }
export class CameraRig {
  orbit = false
  az = -0.23
  pitch = 0.57
  radius = 37
  private target = new T.Vector3()
  private yaw = 0
  // A held drag is rider-relative; Mouse + WASD passes a world-space aim.
  // The camera never writes to board physics or rail balance.
  private side = 0
  private tilt = 0
  private desiredSide = 0
  private desiredTilt = 0
  private hold = 0
  private force = true
  private eyeHeight = 0
  private shove = 0
  private rollHit = 0
  constructor(readonly camera: T.PerspectiveCamera) {}
  toggle() {
    this.releaseLook(true)
    this.orbit = !this.orbit
    this.snap()
  }
  get viewYaw() {
    return this.yaw + this.side
  }
  get viewTilt() {
    return this.tilt
  }
  snap() {
    this.force = true
    this.shove = this.rollHit = 0
  }
  hit(weight: number, side: number, motor: boolean) {
    this.shove = Math.max(this.shove, weight * (motor ? 0.23 : 0.29))
    this.rollHit = -side * Math.max(Math.abs(this.rollHit), weight * (motor ? 0.046 : 0.071))
  }
  lookAround(dx: number, dy: number) {
    if (this.orbit || !(dx || dy)) return
    this.hold = Infinity
    this.desiredSide = wrap(this.desiredSide + dx * 0.0065)
    this.desiredTilt = clamp(this.desiredTilt + dy * 0.0045, -0.4, 0.7)
  }
  releaseLook(immediate = false) {
    if (immediate) this.hold = this.side = this.desiredSide = this.tilt = this.desiredTilt = 0
    else if (this.hold === Infinity) this.hold = 0.25
  }
  private updateLook(dt: number) {
    if (!this.hold && !this.side && !this.tilt) return 0
    this.hold = Math.max(0, this.hold - dt)
    if (!this.hold) this.desiredSide = this.desiredTilt = 0
    const k = 1 - Math.exp(-dt * (this.hold ? 45 : 8.5))
    // Limit angular speed on large deltas, avoiding a straight cut through
    // the skater. After release take the short way back, even after a full turn.
    const step = Math.min(0.7, dt * 12)
    this.side = wrap(this.side + clamp(wrap(this.desiredSide - this.side) * k, -step, step))
    this.tilt += (this.desiredTilt - this.tilt) * k
    if (!this.hold && Math.abs(this.side) + Math.abs(this.tilt) < 0.0005) this.releaseLook(true)
    return clamp((Math.abs(this.side) + Math.abs(this.tilt) * 2) * 1.3)
  }
  drag(dx: number, dy: number) {
    this.az -= dx * 0.006
    this.pitch = clamp(this.pitch + dy * 0.006, 0.21, 1.5)
  }
  zoom(dy: number) {
    this.radius = clamp(this.radius + dy * 0.051, 9, 135)
  }
  update(dt: number, p: Physics, t: number, title: boolean, aim?: Aim, driving = false) {
    let fov = 62,
      bank = 0
    const follow = !title && !this.orbit
    let glance = 0
    if (!follow) {
      const a = title ? 1.098 + 0.112 * Math.sin(t * 0.105) : this.az,
        b = title ? 0.217 + 0.043 * Math.cos(t * 0.134) : this.pitch,
        d = title ? 17.85 + 1.2 * Math.cos(t * 0.14) : this.radius
      const x = title ? 90.3 : p.x,
        z = title ? -535.3 : p.z
      const h = surfaceY(x, z)
      look.set(x, h + (title ? 1.79 : 1.7), z)
      want.set(x + Math.sin(a) * Math.cos(b) * d, h + d * Math.sin(b) + 2, z + Math.cos(a) * Math.cos(b) * d)
      if (!title) {
        for (const box of wallsAt(want.x, want.z))
          if (wallContact(want.x, want.z, box, 0.45))
            want.y = Math.max(want.y, surfaceY(want.x, want.z) + box.height + 8)
      }
      fov = title ? 37 : 57
    } else {
      const speed = clamp(p.speed / (driving ? 27 : 16), 0, 1.1)
      const previousYaw = this.yaw
      this.yaw = this.force
        ? p.a
        : this.yaw + Math.atan2(Math.sin(p.a - this.yaw), Math.cos(p.a - this.yaw)) * (1 - Math.exp(-dt * 12))
      if (aim) {
        // Compensate for the board catching up under a fixed line of sight:
        // once the mouse stops, the world-facing view must not keep spinning.
        if (!this.force) this.side = wrap(this.side + previousYaw - this.yaw)
        this.hold = Infinity
        this.desiredSide = wrap(aim.yaw - this.yaw)
        this.desiredTilt = aim.tilt
      }
      glance = this.updateLook(dt)
      const angle = this.yaw + this.side
      const dx = Math.sin(angle),
        dz = -Math.cos(angle)
      this.eyeHeight = this.force ? p.y : this.eyeHeight + (p.y - this.eyeHeight) * (1 - Math.exp(-dt * 8.6))
      const h = surfaceY(p.x, p.z)
      const center = h + (driving ? 1.2 : 1.02) + this.eyeHeight * 0.74
      let eye = h + (driving ? 3.75 : 2.09) + 0.52 * speed + this.eyeHeight * 0.79
      let length = (driving ? 6.7 : 3.81) + speed * (driving ? 1.85 : 1.14)
      if (this.tilt) {
        const elevation = clamp(Math.atan2(eye - center, length) + this.tilt, -0.1, 1)
        const distance = Math.hypot(length, eye - center)
        length = Math.cos(elevation) * distance
        eye = center + Math.sin(elevation) * distance
      }
      // Probe along the actual view arm, not the board's heading.
      const reach = length
      for (let u = 0.36; u < length + 0.16; u += 0.34) {
        probe.x = p.x - u * dx
        probe.z = p.z - u * dz
        if (blocked(probe.x, probe.z, 0.19)) {
          length = Math.max(glance ? 0.12 : 0.47, u - 0.32)
          break
        }
      }
      if (glance && length < reach) eye += (center - eye) * (1 - length / reach) * glance
      want.set(p.x - dx * length, eye, p.z - dz * length)
      ahead.set(dx, 0, dz)
      look.set(p.x, center, p.z).addScaledVector(ahead, (1.7 + speed * 0.93) * (1 - glance))
      // Keep the spire in frame from the square, smoothly returning to the
      // normal skating angle while moving, turning away or nearing the door.
      if (p.z > station.z - 150) {
        const x = station.x - p.x,
          z = station.z - p.z,
          d = Math.hypot(x, z)
        if (d > 1 && d < 150)
          look.y +=
            0.85 *
            (1 - glance) *
            clamp(((x * dx + z * dz) / d - 0.8) * 5) *
            clamp((150 - d) / 45) *
            clamp(d / 65) *
            (1 - speed * 0.8)
      }
      if (this.shove > 0.003) {
        want.y += this.shove * 0.36
        want.addScaledVector(ahead, -this.shove)
        this.shove *= Math.exp(-dt * 12)
      }
      bank = (driving ? 0.016 : 0.032) * p.steer * speed + this.rollHit
      this.rollHit *= Math.exp(-dt * 10)
      fov = 61 + speed * 13
    }
    const k = this.force ? 1 : 1 - Math.exp(-dt * (follow ? 19 : 7))
    const eye = this.camera.position.lerp(want, k)
    if (glance) {
      // A smoothed camera can cut a corner when the view arm shortens.
      if (blocked(eye.x, eye.z, 0.14)) eye.copy(want)
      eye.y = Math.max(eye.y, surfaceY(eye.x, eye.z) + 0.36)
    }
    this.target.lerp(look, k)
    this.camera.fov += (fov - this.camera.fov) * k
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.target)
    this.camera.rotateZ(bank)
    this.camera.updateMatrixWorld()
    this.force = false
  }
}
