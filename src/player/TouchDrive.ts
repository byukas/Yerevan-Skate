import { clamp } from '../world/Map'
import type { Aim } from './MouseDrive'
import type { PadFrame } from './Physics'

type Control = 'boost' | 'brake' | 'ollie' | 'flip' | 'shove' | 'gas' | 'reverse'
type Stick = { id: number; x: number; y: number; radius: number }
const DEAD_ZONE = 0.14

// Each held control owns one pointer ID. Pointer cancel, lost capture and
// mode changes clear held state without turning a cancelled press into an ollie.
export class TouchDrive {
  private stick?: Stick
  private readonly hands = new Map<number, HTMLButtonElement>()
  private readonly controls = new Set<Control>()
  private slidingView = false
  private readonly view: Aim = { yaw: 0, tilt: 0 }
  private angle = 0
  private frame: PadFrame = {
    drive: 0,
    balance: 0,
    boost: false,
    brake: false,
    jump: false,
    pressed: false,
    pop: false,
    trick: 0,
  }
  constructor(
    private pad: HTMLElement,
    private knob: HTMLElement,
    private ready: () => boolean,
    private getView: () => Aim,
    private gesture: () => void,
    private releaseView: () => void,
  ) {
    pad.addEventListener('pointerdown', (e) => {
      if (!this.ready() || !this.allowed(e) || this.stick || this.hands.has(e.pointerId)) return
      const rect = pad.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      if (!this.aim) this.center()
      this.stick = {
        id: e.pointerId,
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        radius: Math.min(rect.width, rect.height) * 0.4,
      }
      pad.setPointerCapture(e.pointerId)
      this.setStick(e)
      gesture()
      e.preventDefault()
    })
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stick?.id) return
      if (!this.ready()) return this.cancel()
      this.setStick(e)
    })
    const endStick = (e: PointerEvent) => {
      if (this.stick?.id !== e.pointerId) return
      this.dropStick()
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      pad.addEventListener(type, endStick)
  }
  get aim() {
    return this.stick || this.slidingView ? this.view : undefined
  }
  get gas() {
    return this.controls.has('gas')
  }
  get reverse() {
    return this.controls.has('reverse')
  }
  get lookAim() {
    return this.slidingView ? this.view : undefined
  }
  get heading() {
    return this.frame.drive > 0 ? this.view.yaw + this.angle : undefined
  }
  private center() {
    const view = this.getView()
    this.view.yaw = view.yaw
    this.view.tilt = view.tilt
  }
  look() {
    if (!this.ready() || this.slidingView) return false
    if (!this.aim) this.center()
    this.slidingView = true
    this.gesture()
    return true
  }
  move(dx: number, dy: number) {
    if (!this.slidingView) return
    const yaw = this.view.yaw + dx * 0.0059
    this.view.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw))
    this.view.tilt = clamp(this.view.tilt + dy * 0.0045, -0.4, 0.7)
  }
  endLook() {
    if (!this.slidingView) return
    this.slidingView = false
    if (!this.aim) this.releaseView()
  }
  private allowed(e: PointerEvent) {
    return e.pointerType !== 'mouse' || e.button === 0
  }
  private setStick(e: PointerEvent) {
    const { x, y, radius } = this.stick!
    const dx = (e.clientX - x) / radius,
      dy = (e.clientY - y) / radius
    const r = Math.hypot(dx, dy)
    const d = Math.max(r, 1)
    this.knob.style.transform =
      'translate(' + ((dx / d) * radius).toFixed(1) + 'px,' + ((dy / d) * radius).toFixed(1) + 'px)'
    this.frame.drive = clamp((r - DEAD_ZONE) / (1 - DEAD_ZONE))
    this.frame.balance = this.frame.drive ? clamp(dx, -1, 1) : 0
    if (this.frame.drive) this.angle = Math.atan2(dx, -dy)
  }
  private dropStick() {
    const s = this.stick
    if (!s) return
    this.stick = undefined
    this.knob.style.transform = ''
    this.frame.drive = this.frame.balance = 0
    if (this.pad.hasPointerCapture(s.id)) this.pad.releasePointerCapture(s.id)
    if (!this.aim) this.releaseView()
  }
  button(button: HTMLButtonElement, key: Control) {
    button.addEventListener('pointerdown', (e) => {
      if (
        !this.ready() ||
        !this.allowed(e) ||
        this.controls.has(key) ||
        this.hands.has(e.pointerId) ||
        this.stick?.id === e.pointerId
      )
        return
      this.hands.set(e.pointerId, button)
      this.controls.add(key)
      button.setPointerCapture(e.pointerId)
      button.dataset.held = '1'
      if (key === 'boost') this.frame.boost = true
      if (key === 'brake') this.frame.brake = true
      if (key === 'ollie') this.frame.jump = this.frame.pressed = true
      if (key === 'flip' || key === 'shove') this.frame.trick = key === 'flip' ? 1 : 2
      this.gesture()
      e.preventDefault()
    })
    const end = (e: PointerEvent) => {
      if (this.hands.get(e.pointerId) !== button) return
      this.dropButton(button, e.pointerId, key, e.type === 'pointerup')
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      button.addEventListener(type, end)
  }
  private dropButton(button: HTMLButtonElement, id: number, key: Control, pop: boolean) {
    this.hands.delete(id)
    this.controls.delete(key)
    delete button.dataset.held
    if (button.hasPointerCapture(id)) button.releasePointerCapture(id)
    if (key === 'boost') this.frame.boost = false
    if (key === 'brake') this.frame.brake = false
    if (key === 'ollie') {
      this.frame.jump = false
      this.frame.pop = pop
      if (!pop) this.frame.pressed = false
    }
    if (!pop && (key === 'flip' || key === 'shove') && this.frame.trick === (key === 'flip' ? 1 : 2))
      this.frame.trick = 0
  }
  sample() {
    const { drive, balance, boost, brake, jump, pressed, pop, trick } = this.frame
    if (drive || balance || boost || brake || jump || pressed || pop || trick) return this.frame
    return undefined
  }
  consume() {
    this.frame.pressed = this.frame.pop = false
    this.frame.trick = 0
  }
  cancel() {
    this.dropStick()
    this.endLook()
    for (const [id, button] of this.hands) this.dropButton(button, id, button.dataset.pad as Control, false)
    this.consume()
  }
}
