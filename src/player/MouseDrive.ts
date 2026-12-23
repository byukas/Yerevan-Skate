import { clamp } from '../world/Map'
import type { Physics } from './Physics'

export type Aim = { yaw: number; tilt: number }
type Mode = 'off' | 'pending' | 'locked' | 'window' | 'held'
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

// The aim is a world direction, not an offset added to the turning board.
// Only a click on the explicit mode button can start a new Pointer Lock request.
export class MouseDrive {
  private mode: Mode = 'off'
  private surface?: HTMLCanvasElement
  private ticket = 0
  private settling = 0
  private readonly target: Aim = { yaw: 0, tilt: 0 }
  constructor(
    private events: Document,
    private scene: () => HTMLCanvasElement | undefined,
    private changed: (mode: Mode) => void,
  ) {
    events.addEventListener('pointerlockchange', () => {
      const lock = events.pointerLockElement
      if (lock && lock === this.surface) {
        if (this.scene() !== lock || !this.engaged) {
          // A delayed grant after opening a dialog must immediately give the cursor back.
          this.stop()
        } else if (this.mode === 'held') {
          // Held-button steering never requests a lock. Discard any late older grant.
          events.exitPointerLock()
        } else {
          // The browser can report its initial pointer warp from the toolbar
          // to the centre as a single very large relative motion event.
          this.settling = 2
          this.set('locked')
        }
      } else if (this.mode === 'locked') this.stop()
    })
    events.addEventListener('pointerlockerror', () => this.fallback(this.ticket))
    events.addEventListener('mousemove', (e) => {
      if (this.mode === 'held' || !this.aim || e.target !== this.surface || this.scene() !== this.surface)
        return
      if (this.mode === 'locked' && events.pointerLockElement !== this.surface) return
      const x = e.movementX,
        y = e.movementY
      if (!Number.isFinite(x) || !Number.isFinite(y)) return
      if (this.mode === 'locked' && this.settling && (x || y)) {
        // Relative mouse events can queue behind the first frame for hundreds
        // of ms. Ignore only implausible warp samples, not a timed input window.
        this.settling--
        if ((Math.abs(x) > 190 && Math.abs(y) > 105) || Math.abs(x) > 480 || Math.abs(y) > 350) return
      }
      this.turn(x, y)
    })
  }
  get engaged() {
    return this.mode !== 'off'
  }
  get aim() {
    return this.mode === 'locked' || this.mode === 'window' || this.mode === 'held' ? this.target : undefined
  }
  private set(mode: Mode) {
    if (this.mode === mode) return
    this.mode = mode
    this.changed(mode)
  }
  private fallback(ticket: number) {
    if (this.ticket !== ticket || this.mode !== 'pending') return
    // Some embedded tabs disallow locking. The cursor remains visible: motion
    // over the scene alone changes direction, never mouse motion over UI.
    if (this.surface !== this.scene() || this.events.pointerLockElement) this.stop()
    else this.set('window')
  }
  align(heading: number) {
    this.target.yaw = heading
    this.target.tilt = 0
  }
  private turn(dx: number, dy: number) {
    this.target.yaw = wrap(this.target.yaw + dx * 0.0045)
    this.target.tilt = clamp(this.target.tilt + dy * 0.0034, -0.4, 0.7)
  }
  hold(heading: number, tilt: number) {
    const canvas = this.scene()
    if (!canvas || this.engaged || this.events.pointerLockElement) return false
    this.surface = canvas
    this.target.yaw = heading
    this.target.tilt = tilt
    this.set('held')
    return true
  }
  drag(dx: number, dy: number) {
    if (this.mode === 'held') this.turn(dx, dy)
  }
  release() {
    if (this.mode === 'held') this.stop()
  }
  request(heading: number) {
    const canvas = this.scene()
    if (!canvas || this.engaged || this.events.pointerLockElement) return
    this.surface = canvas
    this.align(heading)
    this.set('pending')
    const ticket = ++this.ticket
    try {
      // Some older implementations return void and only fire document events.
      canvas.requestPointerLock()?.catch(() => this.fallback(ticket))
    } catch {
      this.fallback(ticket)
    }
  }
  stop() {
    this.ticket++
    this.set('off')
    if (this.surface && this.events.pointerLockElement === this.surface) this.events.exitPointerLock()
  }
  tick(p: Physics, dt: number) {
    if (!this.aim) return
    if (this.surface !== this.scene()) {
      this.stop()
      return
    }
    // A/D trim the aiming direction, except on rails where they balance.
    if (!p.rail) {
      const axis = Number(p.keys.right) - Number(p.keys.left)
      if (axis) this.target.yaw = wrap(this.target.yaw + axis * (2.55 - 0.055 * p.speed) * dt)
    }
    return this.target.yaw
  }
}
