import * as T from 'three'
import { joint, part, cylinder, ball, material, quad } from '../world/Primitives'
import { surfaceY } from '../world/Kentron'
import { Physics } from './Physics'
import { riderMaterials } from './RiderMaterials'
import { floorAt, clamp } from '../world/Map'
const jacket = 0x1edac6,
  sleeve = 0x138697,
  navy = 0x15223a,
  black = 0x091329,
  orange = 0xff7332,
  cream = 0xffedcf,
  skin = 0xb47856
const v1 = new T.Vector3(),
  v2 = new T.Vector3(),
  mid = new T.Vector3(),
  ref = new T.Vector3(0, 1, 0)
function bone(m: T.Mesh, x: number, y: number, z: number, u: number, v: number, w: number) {
  v1.set(x, y, z)
  v2.set(u, v, w)
  m.position.lerpVectors(v1, v2, 0.5)
  mid.subVectors(v1, v2)
  m.scale.y = mid.length() + 0.038
  m.quaternion.setFromUnitVectors(ref, mid.normalize())
}
export class SkaterController extends Physics {
  readonly model = new T.Group()
  private body = joint(this.model, 0, 0, 0)
  private trunk = joint(this.body, 0, 0.94, 0)
  private head = joint(this.trunk, 0, 0.69, 0)
  private deck = joint(this.model, 0, 0.122, 0)
  private legs: { upper: T.Mesh; lower: T.Mesh; foot: T.Group; arm: T.Mesh; wrist: T.Mesh; hand: T.Mesh }[] =
    []
  private wheels: T.Mesh[] = []
  private shadow: T.Mesh
  private marks: T.Mesh[] = []
  private sparks: T.Mesh[] = []
  private index = 0
  private lastSkid = 0
  constructor(scene: T.Group) {
    super()
    scene.add(this.model)
    const kit = riderMaterials()
    const deck = this.deck,
      body = this.trunk
    part(deck, 0, 0, 0, 0.295, 0.049, 0.91, cream)
    part(deck, 0, 0.027, 0, 0.287, 0.009, 0.895, black)
    part(deck, 0, -0.022, 0, 0.29, 0.013, 0.53, 0xff255c)
    part(deck, 0, -0.033, 0, 0.22, 0.019, 0.045, 0xd4ff60).rotation.y = 0.43
    for (let s of [-1, 1]) {
      part(deck, 0, 0.03, s * 0.477, 0.275, 0.052, 0.14, orange).rotation.x = -s * 0.32
      part(deck, 0, -0.05, s * 0.297, 0.286, 0.064, 0.091, 0xc2c7ed)
      for (let i of [-1, 1]) {
        const wheel = part(deck, 0.147 * i, -0.064, s * 0.297, 0.111, 0.064, 0.111, cream, cylinder)
        wheel.rotation.z = Math.PI / 2
        this.wheels.push(wheel)
        part(wheel, 0, i * 0.494, 0, 0.55, 0.04, 0.48, orange, cylinder)
      }
    }
    part(body, 0, 0.24, 0, 0.52, 0.63, 0.35, kit.ripstop, cylinder)
    part(body, 0, 0.046, 0, 0.539, 0.17, 0.371, sleeve, cylinder)
    part(body, 0, 0.48, 0, 0.556, 0.255, 0.423, 0x17afaa, ball)
    part(body, 0, 0.544, 0.086, 0.582, 0.267, 0.39, jacket, ball)
    // Backpack with a diagonal safety stripe and two buckles.
    part(body, 0, 0.274, 0.222, 0.378, 0.49, 0.195, navy)
    part(body, 0, 0.407, 0.282, 0.367, 0.268, 0.181, kit.badge, ball)
    part(body, 0, 0.188, 0.344, 0.302, 0.197, 0.059, kit.pouch)
    part(body, 0, 0.258, 0.377, 0.311, 0.021, 0.027, 0x91acae)
    part(body, 0.108, 0.238, 0.391, 0.018, 0.048, 0.018, 0xffc060)
    part(body, 0, 0.166, 0.383, 0.187, 0.045, 0.018, orange).rotation.z = 0.55
    part(body, 0, 0.08, 0.374, 0.246, 0.049, 0.043, 0x87e6e9)
    for (const s of [-1, 1]) {
      part(body, s * 0.164, 0.32, 0, 0.076, 0.465, 0.383, navy).rotation.z = s * 0.065
      part(body, s * 0.165, 0.37, 0.208, 0.068, 0.071, 0.042, cream)
    }
    part(this.head, 0, 0.049, 0, 0.36, 0.387, 0.367, skin, ball)
    part(this.head, 0, 0.061, 0.089, 0.391, 0.344, 0.368, 0x442733, ball)
    part(this.head, 0, 0.199, 0, 0.436, 0.357, 0.436, kit.knit, ball)
    part(this.head, 0, 0.133, 0, 0.438, 0.102, 0.431, 0xff9644, cylinder)
    part(this.head, 0, 0.135, 0.209, 0.106, 0.068, 0.028, cream)
    part(this.head, 0, 0.135, 0.226, 0.055, 0.018, 0.016, navy)
    part(this.head, 0, 0.174, 0, 0.444, 0.011, 0.443, 0xe66c31, cylinder)
    part(this.head, 0, 0.088, 0, 0.441, 0.018, 0.44, 0xd34d26, cylinder)
    for (const s of [-1, 1]) {
      part(this.head, s * 0.074, 0.038, -0.167, 0.025, 0.033, 0.013, black)
      part(this.head, s * 0.176, 0.004, 0, 0.053, 0.076, 0.087, skin, ball)
      const foot = joint(this.body, 0, 0.21, s * 0.235)
      part(foot, 0, 0, 0, 0.319, 0.109, 0.147, cream)
      part(foot, 0, -0.039, 0, 0.342, 0.054, 0.15, black)
      part(foot, 0.024, 0.021, 0, 0.158, 0.088, 0.153, orange)
      const upper = part(this.body, 0, 0.71, 0, 0.199, 0.45, 0.215, navy, cylinder),
        lower = part(this.body, 0, 0.36, 0, 0.168, 0.378, 0.18, 0x33456b, cylinder)
      const arm = part(body, 0, 0, 0, 0.164, 0.3, 0.17, kit.ripstop, cylinder),
        wrist = part(body, 0, 0, 0, 0.127, 0.28, 0.148, sleeve, cylinder)
      const hand = part(body, 0, 0, 0, 0.115, 0.144, 0.126, skin, ball)
      this.legs.push({ foot, upper, lower, arm, wrist, hand })
    }
    this.model.traverse((m) => {
      if (m instanceof T.Mesh) m.castShadow = true
    })
    this.shadow = part(scene, 0, 0, 0, 1.48, 2.11, 1, material(0x010527, 0.97, 3), quad)
    this.shadow.rotation.x = -Math.PI / 2
    for (let i = 0; i < 32; i++) {
      const q = part(scene, 0, 0, 0, 0.028, 0.009, 0.28, 0x0c1022)
      q.visible = false
      this.marks.push(q)
    }
    for (let i = 0; i < 16; i++)
      this.sparks.push(part(this.model, 0, 0, 0, 0.018, 0.021, 0.14, material(i % 2 ? 0xffb044 : cream, 3)))
  }
  setSkating(on: boolean) {
    this.model.visible = this.shadow.visible = on
    if (!on) for (const mark of this.marks) mark.visible = false
  }
  animate(t: number) {
    const k = this.keys,
      air = this.inAir,
      grind = !!this.rail,
      roll = this.steer * Math.min(1, this.speed / 6),
      stomp = this.landing / 0.19
    const c = clamp(this.charge + stomp * 0.56 + (air ? 0.31 : 0) + (grind ? 0.41 : 0))
    const pump =
      this.ground && (k.push || k.fast) && !this.skid && this.speed > 0.2
        ? Math.max(0, Math.sin(this.stride))
        : 0
    const terrain = surfaceY(this.x, this.z)
    this.model.position.set(this.x, terrain + this.y + 0.037, this.z)
    this.model.rotation.y = -this.a
    this.body.rotation.y = 0.58
    this.body.rotation.z = -roll * 0.205
    this.trunk.position.y = 0.915 - 0.267 * c - 0.051 * pump
    this.trunk.rotation.x = -0.208 - c * 0.514 - this.speed * 0.005
    this.trunk.rotation.y = -0.16
    this.trunk.rotation.z = grind ? this.balance * 0.38 : 0
    this.head.rotation.y = -0.43 - roll * 0.44
    this.head.rotation.x = 0.17 + c * 0.273
    const spin = this.spin ? 1 - this.spin / 0.36 : 0
    this.deck.rotation.set(
      air ? clamp(this.vy * 0.025, -0.18, 0.165) : 0,
      this.flip === 2 ? Math.PI * 2 * spin : this.skid ? 0.52 : 0,
      this.flip === 1 ? Math.PI * 2 * spin : -roll * 0.095,
      'YXZ',
    )
    for (const wheel of this.wheels) wheel.rotation.x = -this.stride * 6
    for (let i = 0; i < this.legs.length; i++) {
      const { upper, lower, foot, arm, wrist, hand } = this.legs[i],
        s = i * 2 - 1
      const kick = i === 1 ? pump : 0,
        fx = -s * 0.119 + kick * 0.33 - (this.skid ? s * 0.123 : 0),
        fy = 0.207 + (this.spin ? 0.145 : 0) - kick * 0.072,
        fz = s * 0.209 + kick * 0.35
      foot.position.set(fx, fy, fz)
      foot.rotation.y = i === 0 ? -0.17 : -0.45
      foot.rotation.x = kick * 0.34
      const kx = 0.08 - c * 0.23 + s * 0.115,
        ky = (this.trunk.position.y + fy) / 2 + 0.034,
        kz = fz * 0.9 - 0.156 - c * 0.153
      bone(upper, 0.102 * s, this.trunk.position.y + 0.031, 0, kx, ky, kz)
      bone(lower, kx, ky, kz, fx, fy + 0.038, fz)
      const open = (grind ? 1 : air ? 0.76 : 0.14) + Math.abs(roll) * 0.25,
        ex = s * (0.32 + 0.24 * open),
        ey = 0.229 + open * 0.21 + 0.13 * c,
        ez = s * (0.062 + 0.12 * pump)
      const hx = s * (0.38 + 0.42 * open),
        hy = ey - 0.25 + open * 0.26 + s * roll * 0.2,
        hz = ez - 0.168
      bone(arm, s * 0.207, 0.461, 0, ex, ey, ez)
      bone(wrist, ex, ey, ez, hx, hy, hz)
      hand.position.set(hx, hy, hz)
    }
    this.shadow.position.set(this.x, terrain + floorAt(this.x, this.z) + 0.077, this.z)
    this.shadow.rotation.y = 0
    if (this.skid && t - this.lastSkid > 0.026) {
      this.lastSkid = t
      for (const s of [-1, 1]) {
        const m = this.marks[this.index++ % this.marks.length]
        m.visible = true
        m.position.set(
          this.x + s * 0.127 * Math.cos(this.a),
          terrain + this.y + 0.068,
          this.z + s * 0.127 * Math.sin(this.a),
        )
        m.rotation.y = -this.a
        m.userData.t = t
      }
    }
    for (const m of this.marks) if (m.visible && t - m.userData.t > 3) m.visible = false
    for (let i = 0; i < this.sparks.length; i++) {
      const m = this.sparks[i]
      m.visible = grind
      if (grind) {
        const a = (t * (3.3 + (i % 3)) + 0.619 * i) % 1
        m.position.set(Math.sin(i * 35) * a * 0.27, 0.04 + 0.215 * Math.sin(a * 3.14), 0.29 + a * 0.84)
        m.rotation.x = Math.cos(a * 3.14) * 0.51
      }
    }
  }
}
