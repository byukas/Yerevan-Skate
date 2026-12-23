import { type Rail, type Rect, inside, surfaces, clamp, floorAt, cars, rails, railY } from '../world/Map'
import { extent, start, wallContact, wallsAt } from '../world/Kentron'
export type Cue =
  | 'pop'
  | 'land'
  | 'flip'
  | 'shove'
  | 'rail'
  | 'fall'
  | 'bank'
  | 'bell'
  | 'win'
  | 'start'
  | 'skid'
export type SkateEvent = { type: Cue; rail?: Rail; points?: number }
import { validMove } from '../world/Kentron'
export type PadFrame = {
  drive: number
  balance: number
  boost: boolean
  brake: boolean
  jump: boolean
  pressed: boolean
  pop: boolean
  trick: number
}
export class Input {
  push = false
  stop = false
  fast = false
  left = false
  right = false
  jump = false
  pop = false
  pressed = false
  trick = 0
  reset() {
    this.push = this.stop = this.fast = this.left = this.right = this.jump = this.pop = this.pressed = false
    this.trick = 0
  }
}
export class Physics {
  x = start.x
  z = start.z
  y = 0
  a = start.a
  speed = 0
  vy = 0
  steer = 0
  charge = 0
  ground = true
  skid = false
  rail: Rail | null = null
  balance = 0
  slide = 0
  spin = 0
  flip = 0
  stab = 0
  stride = 0
  landing = 0
  base = 0
  chain = 0
  grace = 0
  last = ''
  score = 0
  best = 0
  total = 0
  lastBank = 0
  readonly keys = new Input()
  notify: (e: SkateEvent) => void = () => {}
  private direction = -1
  private pushing = false
  private touchPushing = false
  private detach = 0
  private bump = 0
  private buffer = 0
  private release = false
  private airborne = 0
  get combo() {
    return Math.round(this.base * (1 + Math.min(8, this.chain - 1) * 0.5))
  }
  get mult() {
    return 1 + Math.max(0, Math.min(8, this.chain - 1)) * 0.5
  }
  hitCrowd(weight: number, side: number) {
    this.speed *= 1 - (0.1 + 0.24 * weight)
    this.steer = clamp(this.steer - side * 0.28 * weight, -1, 1)
    this.a -= side * 0.11 * weight
    this.landing = Math.max(this.landing, 0.12 + weight * 0.16)
    this.clear()
  }
  get inAir() {
    return !this.ground && !this.rail
  }
  respawn(x = start.x, z = start.z, a = start.a) {
    this.x = x
    this.z = z
    this.a = a
    this.y = floorAt(x, z)
    this.ground = true
    this.rail = null
    this.skid = false
    this.speed =
      this.steer =
      this.vy =
      this.charge =
      this.flip =
      this.spin =
      this.balance =
      this.slide =
      this.stab =
      this.airborne =
      this.buffer =
      this.detach =
      this.bump =
        0
    this.release = false
    this.landing = this.stride = 0
    this.keys.reset()
    this.clear()
  }
  clear() {
    this.chain = this.base = this.grace = this.lastBank = 0
    this.last = ''
  }
  private hit(name: string, p: number) {
    this.chain++
    this.base += p
    this.last = name
    this.grace = 2.45
  }
  bank() {
    if (!this.chain) return
    const n = this.combo
    this.best = Math.max(n, this.best)
    this.score += n
    this.clear()
    this.lastBank = n
    this.notify({ type: 'bank', points: n })
  }
  private jump(v: number, linked = false) {
    // A small kick from a standstill lets a rider retry a ledge without turning around.
    if (!linked && this.pushing && this.speed < 2.25) this.speed = 2.25
    this.notify({ type: 'pop', rail: this.rail || undefined })
    if (!linked) this.hit('Ollie', 90)
    else this.hit('Pop out', 120)
    this.ground = false
    this.rail = null
    this.vy = v
    this.charge = 0
    this.buffer = 0
    this.airborne = 0
    this.detach = linked ? 0.98 : 0.09
  }
  private crash() {
    this.rail = null
    this.y = floorAt(this.x, this.z)
    this.ground = true
    this.speed = 0
    this.vy = 0
    this.spin = this.flip = this.charge = 0
    this.detach = 0.52
    this.bump = 0.68
    this.landing = 0.32
    this.clear()
    this.notify({ type: 'fall' })
  }
  private resolve(b: Rect) {
    const dx = this.x - b.x,
      dz = this.z - b.z,
      u = b.w * 0.5 + 0.32 - Math.abs(dx),
      v = b.d * 0.5 + 0.32 - Math.abs(dz)
    if (u <= 0 || v <= 0) return
    if (u < v) this.x += Math.sign(dx || 1) * u
    else this.z += Math.sign(dz || 1) * v
    this.rebound()
  }
  private rebound() {
    if (this.speed > 3.8 && this.bump <= 0) {
      this.crash()
      return
    }
    this.speed *= 0.84
    if (this.ground && (this.keys.push || this.touchPushing) && Math.abs(this.steer) > 0.1) {
      const v = this.steer * 0.046
      this.x += Math.cos(this.a) * v
      this.z += Math.sin(this.a) * v
    }
  }
  tick(dt: number, heading?: number, pad?: PadFrame) {
    const k = this.keys,
      ax = clamp(Number(k.right) - Number(k.left) + (this.rail ? (pad?.balance ?? 0) : 0), -1, 1),
      driving = this.ground || this.rail,
      fast = k.fast || pad?.boost,
      holdBrake = k.stop || pad?.brake,
      drive = pad?.drive ?? 0,
      throttle = k.push || fast ? 1 : drive ? 0.25 + 0.75 * drive : 0,
      jump = k.jump || pad?.jump,
      pressed = k.pressed || pad?.pressed,
      pop = (k.pop || pad?.pop) && !jump
    this.bump -= dt
    this.detach -= dt
    this.buffer -= dt
    this.stab -= dt
    this.landing = Math.max(0, this.landing - dt)
    // A mouse turn has a bounded radius and a fixed world target. Looking
    // around at rest does not start or turn the board. Do not feed look input
    // into rail balance; jumping, tricks, contacts and timers use the same tick.
    this.touchPushing = drive > 0 || !!pad?.boost
    const push = (this.pushing = throttle > 0)
    const guided = heading !== undefined && !this.rail
    const gap = guided ? Math.atan2(Math.sin(heading - this.a), Math.cos(heading - this.a)) : 0
    const rate = (5.6 - 0.19 * this.speed) * (this.ground ? 1 : 0.63)
    const lead = guided && (push || ax || this.speed > 0.04) ? clamp((gap * 10) / rate, -1, 1) : 0
    this.steer += ((guided ? lead : ax) - this.steer) * (1 - Math.exp(-dt * 13))
    const was = this.skid
    this.skid = !!(this.ground && holdBrake && this.speed > 3.6)
    if (!was && this.skid) this.notify({ type: 'skid' })
    if (driving) {
      const target = holdBrake ? 0 : fast ? 16 : 10.7 * throttle
      if (holdBrake) this.speed = Math.max(0, this.speed - dt * 12)
      else if (push && this.speed < target)
        // Turn first rather than launching away from the view on a U-turn.
        this.speed = Math.min(
          target,
          this.speed + dt * (fast ? 9.3 : 7.45 * throttle) * (guided ? Math.max(0, Math.cos(gap)) : 1),
        )
      else if (!push || this.speed > target)
        this.speed = Math.max(0, this.speed - dt * (this.rail ? 0.42 : 0.78 + 0.047 * this.speed))
      this.stride += this.speed * dt * 0.92
    }
    if (guided) this.a += lead * rate * dt
    else if (!this.rail)
      this.a +=
        this.steer * dt * (this.ground ? 1 : 0.63) * (2.64 - this.speed * 0.065) * (this.skid ? 1.25 : 1)
    // Short landing buffer makes physical key-up timing forgiving.
    if (pressed && this.rail) {
      this.jump(6.35, true)
      this.release = true
    } else if (pressed && this.ground) this.release = false
    if (jump && this.ground) this.charge = clamp(this.charge + dt * 1.85)
    else if (!pop && !pressed) this.charge = 0 // cancellation is not a release-to-jump
    if (pop) {
      if (!this.release) {
        if (this.rail) this.jump(6.35, true)
        else this.buffer = 0.125
      }
      this.release = false
    }
    k.pressed = k.pop = false
    if (this.ground && this.buffer > 0) this.jump(5.5 + this.charge * 2.8)
    const stunt = k.trick || pad?.trick
    k.trick = 0
    if (this.inAir && stunt && this.spin <= 0 && this.stab <= 0 && this.vy > -4) {
      this.flip = stunt
      this.spin = 0.36
      this.stab = 0.32
      this.notify({ type: stunt === 1 ? 'flip' : 'shove' })
    }
    if (this.spin > 0) {
      this.spin -= dt
      if (this.spin <= 0) {
        this.hit(this.flip === 1 ? 'Kickflip' : 'Pop Shuvit', this.flip === 1 ? 330 : 290)
        this.spin = this.flip = 0
      }
    }
    if (this.rail) {
      this.slide += dt
      this.balance += dt * (0.19 * Math.cos(this.slide * 2.8) + this.balance * 0.73 + ax * 1.23)
      this.z += this.direction * this.speed * dt
      this.y = railY(this.rail, this.z)
      this.base += dt * (85 + 19 * this.speed)
      if (Math.abs(this.balance) >= 1 || this.speed < 0.45) {
        this.crash()
        return
      }
      if (this.z < this.rail.end || this.z > this.rail.z) {
        this.rail = null
        this.detach = 0.33
        this.vy = 0.88
        this.airborne = 0
        this.ground = false
      }
    } else {
      const vx = Math.sin(this.a) * this.speed,
        vz = -Math.cos(this.a) * this.speed,
        old = this.y
      const safeX = this.x,
        safeZ = this.z
      if (validMove(this.x + vx * dt, this.z + vz * dt)) {
        this.x += vx * dt
        this.z += vz * dt
      } else this.speed = 0
      this.x = clamp(this.x, extent.left, extent.right)
      this.z = clamp(this.z, extent.north, extent.south)
      if (
        (this.x === extent.left ||
          this.x === extent.right ||
          this.z === extent.north ||
          this.z === extent.south) &&
        this.speed > 3.8 &&
        this.bump <= 0
      )
        this.crash()
      for (const b of wallsAt(this.x, this.z)) {
        const hit = wallContact(this.x, this.z, b, 0.32)
        if (!hit) continue
        this.x += hit.x
        this.z += hit.z
        this.rebound()
      }
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i]
        if (!c.live || this.y >= 1.28 || Math.abs(this.x - c.x) > 3 || Math.abs(this.z - c.z) > 3) continue
        const cs = Math.cos(c.angle),
          sn = Math.sin(c.angle)
        const u = (this.x - c.x) * cs - (this.z - c.z) * sn,
          v = (this.x - c.x) * sn + (this.z - c.z) * cs
        const dw = c.w / 2 + 0.32 - Math.abs(u),
          dd = c.d / 2 + 0.32 - Math.abs(v)
        if (dw <= 0 || dd <= 0) continue
        if (!c.mph) {
          const a = dw < dd ? Math.sign(u || 1) * dw : 0,
            b = dw < dd ? 0 : Math.sign(v || 1) * dd
          this.x += a * cs + b * sn
          this.z += b * cs - a * sn
          this.rebound()
        } else if (this.bump <= 0) {
          this.speed *= 0.48
          this.bump = 1.5
          this.clear()
          this.notify({ type: 'fall' })
        }
      }
      for (const s of surfaces)
        if (
          s.kind === 'ledge' &&
          this.y < s.h - 0.08 &&
          inside(this, s, 0.32) &&
          !(this.inAir && this.vy > 0 && this.speed <= 2.3)
        )
          this.resolve(s)
      // Contacts at the municipal boundary must not push a stopped player
      // outside or into a sector whose collision index is not ready.
      if (!validMove(this.x, this.z)) {
        this.x = safeX
        this.z = safeZ
        this.speed = 0
      }
      const floor = floorAt(this.x, this.z)
      if (this.ground) {
        if (old - floor > 0.28) {
          this.vy = 0
          this.ground = false
          this.airborne = 0
        } else {
          this.y = floor
          if (floor > 1.36 && floor > old && this.speed > 4) {
            for (const s of surfaces)
              if (s.kind === 'quarter' && inside(this, s)) {
                this.vy = 6.8
                this.speed *= 0.68
                this.a = Math.PI * 2 - this.a + Math.PI
                this.ground = false
                this.airborne = 0
                this.hit('Quarter Air', 200)
                this.notify({ type: 'pop' })
                break
              }
          }
        }
      }
      if (this.inAir) {
        this.airborne += dt
        this.vy -= 16 * dt
        this.y += this.vy * dt
        if (
          this.detach <= 0 &&
          this.speed > 1.5 &&
          Math.abs(vz) > this.speed * 0.59 &&
          this.vy < 1.8 &&
          this.spin <= 0
        ) {
          for (const r of rails) {
            if (Math.abs(this.x - r.x) > 0.94 || this.z > r.z + 0.25 || this.z < r.end - 0.25) continue
            const h = railY(r, this.z)
            if (this.y < h - 0.25 || this.y > h + 0.42) continue
            this.rail = r
            this.x = r.x
            this.y = h
            this.vy = 0
            this.direction = vz > 0 ? 1 : -1
            this.a = vz > 0 ? Math.PI : 0
            this.slide = this.balance = 0
            this.hit('50–50 Grind', 235)
            this.notify({ type: 'rail', rail: r })
            break
          }
        }
        if (!this.rail && this.y <= floor && this.vy <= 0) {
          this.y = floor
          this.ground = true
          this.landing = 0.19
          this.vy = 0
          if (this.spin > 0.09) {
            this.crash()
            return
          }
          if (this.spin > 0) {
            this.hit(this.flip === 1 ? 'Kickflip' : 'Pop Shuvit', this.flip === 1 ? 330 : 290)
            this.spin = this.flip = 0
          }
          this.total++
          this.grace = 2.45
          this.notify({ type: 'land', points: this.combo })
        }
      }
    }
    if (this.ground && this.chain && (this.grace -= dt) <= 0) this.bank()
  }
}
