import * as T from 'three'
import { joint, part, quad, cylinder, material, cube } from './Primitives'
import { rng } from './Map'
import { sheet, tex } from './TextureFactory'
import { departingDriver } from './DepartingDriver'
import { citizens, animateCrowd, surfaceY } from './Kentron'

const dome = new T.SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)
const soft = new T.SphereGeometry(0.5, 6, 4)
const coat = new T.CylinderGeometry(0.42, 0.5, 1, 7)
const skin = [0xc7865a, 0xf0bb8b, 0x985440, 0x613525]
const cloth = [0x98392d, 0xdda96d, 0x244672, 0x3e6655, 0xaf5841, 0x232b39]
// The NPCs face -Z. A face is centred at u=.75 on the existing sphere; the
// coat's zip is at u=.5 on its cylinder. No additional eyes, buttons or pocket
// meshes per person, and no DOM, path or text work while rendering a frame.
function swatch(base: number, face: boolean, style: number) {
  const c = sheet(128, 64)
  const pixels = c.createImageData(128, 64)
  const d = pixels.data
  for (let y = 0, i = 0; y < 64; y++) {
    for (let x = 0; x < 128; x++, i += 4) {
      const u = Math.abs(x - (face ? 96 : 64))
      let tint = base,
        light = 1
      if (face) {
        light = 1 - 0.24 * Math.min(1, Math.abs(y - 30) / 16)
        if (y > 34) light += 0.052
        if ((u - 7) ** 2 / 19 + (y - 35) ** 2 / 8 < 1) {
          tint = 0xb56952
          light = 0.88
        }
        if (u >= 3 && u < 11 && Math.abs(y - 25.5 - 0.12 * u) < 1.2) tint = 0x462629
        if ((u - 7) ** 2 / 4 + (y - 30) ** 2 / 6 < 1) tint = 0x211421
        if (u === 6 && y === 29) tint = 0xf3dcc0
        if (u < 2 && y > 32 && y < 36) light *= 0.78
        if (u <= 4 && Math.abs(39 - y - u * 0.115) < 1) tint = 0x71352e
        if (style === 2 && u < 15 && y > 42 - Math.max(0, u - 5) * 0.7) tint = 0x44262a
      } else {
        light = 0.92 + 0.08 * Math.cos((x - 64) * 0.21) - 0.2 * (y / 64) ** 4
        if (y < 6 || y > 58) light *= 0.72
        if (u < 2 && y > 3 && y < 56) tint = 0x302434
        if (u === 2 && y > 4 && y < 56) light *= 1.26
        if (u < 2 && y >= 10 && y < 14) tint = 0xd7b372
        if (u > 7 && u < 21 && Math.abs(y - 36 - (u - 7) * 0.69) < 1.7) light *= 0.57
        if (style % 3 === 1 && Math.abs((y % 10) - 1) < 1) light *= 0.83
        if (style % 3 === 0 && y > 15 && y < 19) tint = 0xdbbe93
        if (style % 3 === 2 && x > 68 && x < 76 && y > 21 && y < 26) tint = 0xdbcab0
      }
      d[i] = (tint >> 16) * light
      d[i + 1] = ((tint >> 8) & 255) * light
      d[i + 2] = (tint & 255) * light
      d[i + 3] = 255
    }
  }
  c.putImageData(pixels, 0, 0)
  const m = new T.MeshStandardMaterial({ map: tex(c), roughness: 0.89 })
  m.userData.range = 55
  return m
}
type Actor = {
  root: T.Group
  body: T.Group
  hips: T.Group[]
  knees: T.Group[]
  arms: T.Group[]
  speed: number
  umbrella: boolean
}
const crowdModels = [...citizens, departingDriver]
type Cluster = { mesh: T.InstancedMesh; nodes: T.Mesh[] }
export class Neighbours {
  private people: Actor[] = []
  private clusters: Cluster[] = []
  constructor(parent: T.Group) {
    const shadow = material(0x18131b, 1.26, 3)
    const faces = skin.map((c, i) => swatch(c, true, i))
    const tunics = cloth.map((c, i) => swatch(c, false, i))
    const r = rng(4773),
      bins = new Map<string, { g: T.BufferGeometry; m: T.Material; nodes: T.Mesh[] }>()
    for (let k = 0; k < crowdModels.length; k++) {
      const i = this.people.length,
        root = new T.Group(),
        body = joint(root, 0, 0, 0)
      const hips: T.Group[] = [],
        knees: T.Group[] = [],
        arms: T.Group[] = []
      const s = skin[i % skin.length],
        t = cloth[i % cloth.length],
        u = i < citizens.length && i % 4 === 1,
        pants = i % 2 ? 0x182332 : 0x32323b
      const a = 0.9 + r() * 0.17
      root.scale.setScalar(a)
      this.people.push({
        root,
        body,
        hips,
        knees,
        arms,
        speed: 1.04 + r() * 0.47,
        umbrella: u,
      })
      part(root, 0, 0.042, 0, 1.11, 1.58, 1, shadow, quad).rotation.x = -Math.PI / 2
      part(body, 0, 1.163, 0, 0.534, 0.694, 0.349, tunics[i % tunics.length], coat)
      part(body, 0, 1.428, 0, 0.545, 0.249, 0.391, t, soft)
      part(body, 0, 1.505, 0.03, 0.395, 0.131, 0.377, i % 2 ? 0x7e3025 : 0x273544, cylinder)
      part(body, 0, 1.703, 0, 0.331, 0.407, 0.342, faces[i % faces.length], soft)
      part(body, 0, 1.821, 0.036, 0.342, 0.245, 0.354, i % 4 === 1 ? 0xbc926f : 0x291d21, soft)
      part(body, 0, 1.754, 0.098, 0.317, 0.225, 0.238, i % 4 === 1 ? 0xbc926f : 0x291d21, soft)
      if (i % 4 === 2) part(body, 0, 1.836, -0.074, 0.344, 0.142, 0.465, 0x1b2530, soft)
      if (u) {
        const rainStart = body.children.length
        part(body, 0.254, 1.626, -0.181, 0.028, 1.053, 0.031, 0x433636, cylinder)
        const shade = [0xa93732, 0x385478, 0x99663e][(i >> 2) % 3]
        part(body, 0.09, 2.019, -0.08, 1.53, 0.702, 1.53, shade, dome)
        part(body, 0.09, 2.019, -0.08, 1.535, 0.061, 1.535, shade, cylinder)
        part(body, 0.09, 2.376, -0.08, 0.049, 0.103, 0.054, 0x423626, cylinder)
        for (const obj of body.children.slice(rainStart)) obj.userData.rain = true
      }
      for (const sign of [-1, 1]) {
        const hip = joint(body, sign * 0.128, 0.91, 0),
          knee = joint(hip, 0, -0.427, 0)
        hips.push(hip)
        knees.push(knee)
        part(hip, 0, -0.205, 0, 0.178, 0.485, 0.205, pants, coat)
        part(knee, 0, -0.176, 0, 0.147, 0.42, 0.168, pants, coat)
        part(knee, 0, -0.366, -0.054, 0.169, 0.137, 0.327, i % 3 === 1 ? 0xe7daca : 0x0f1722, cube)
        const arm = joint(body, sign * 0.24, 1.42, 0)
        arms.push(arm)
        part(arm, 0, -0.235, 0, 0.129, 0.53, 0.156, t, coat)
        part(arm, 0, -0.531, 0, 0.103, 0.149, 0.121, s, soft)
      }
      root.traverse((n) => {
        if (!(n instanceof T.Mesh)) return
        const key = n.geometry.id + ':' + n.material.uuid
        let bucket = bins.get(key)
        if (!bucket) {
          bucket = { g: n.geometry, m: n.material, nodes: [] }
          bins.set(key, bucket)
        }
        bucket.nodes.push(n)
      })
    }
    for (const { g, m, nodes } of bins.values()) {
      const mesh = new T.InstancedMesh(g, m, nodes.length)
      mesh.frustumCulled = false
      mesh.userData.sunCast = g === coat || g === soft
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      parent.add(mesh)
      this.clusters.push({ mesh, nodes })
    }
  }
  tick(t: number, cam: T.Camera, day = false) {
    animateCrowd(t)
    const look = cam.matrixWorldInverse.elements
    for (let i = 0; i < this.people.length; i++) {
      const a = this.people[i]
      const { x, z, live, angle, fall = 0, gait = 1 } = crowdModels[i]
      if (!live) {
        a.root.visible = false
        continue
      }
      const floor = surfaceY(x, z)
      const dx = x - cam.position.x,
        dz = z - cam.position.z
      a.root.visible =
        dx * dx + dz * dz < 54 * 54 && x * look[2] + floor * look[6] + z * look[10] + look[14] < 3
      if (!a.root.visible) continue
      const stride = t * (a.speed * 5.18) + i * 2.33,
        swing = Math.sin(stride) * gait
      a.root.position.set(x, floor + 0.023, z)
      a.root.rotation.y = angle
      a.body.position.y = 0.038 * Math.abs(swing) * (1 - fall) + 0.26 * fall
      a.body.rotation.x = -1.34 * fall
      a.body.rotation.z = 0.027 * swing * (1 - fall) + (i % 2 ? 0.32 : -0.32) * fall
      for (let j = 0; j < 2; j++) {
        const k = j === 0 ? -1 : 1
        a.hips[j].rotation.x = k * swing * 0.473 * (1 - fall) + 0.088 + 0.3 * fall
        a.knees[j].rotation.x = -0.082 - 0.381 * Math.max(0, Math.cos(stride) * k) * (1 - fall) - 0.43 * fall
        a.arms[j].rotation.x =
          fall > 0.02 ? 0.8 * fall : a.umbrella && !day && j === 1 ? 0.561 : -k * swing * 0.372 + 0.109
      }
      a.root.updateMatrixWorld(true)
    }
    for (const { mesh, nodes } of this.clusters) {
      let count = 0
      for (const n of nodes) {
        if (day && n.userData.rain) continue
        let a: T.Object3D = n
        while (a.parent) a = a.parent
        if (a.visible) mesh.setMatrixAt(count++, n.matrixWorld)
      }
      mesh.count = count
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}
