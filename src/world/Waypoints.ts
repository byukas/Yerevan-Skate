import * as T from 'three'
import { MissionManager, quests } from '../missions/MissionManager'
import { surfaceY } from './Kentron'
import { gates, posters, floorAt } from './Map'
import { type TextureFactory } from './TextureFactory'
import { joint, material, cylinder, part, quad } from './Primitives'
function marker(g: T.Group, c: string) {
  const ring = new T.Group()
  g.add(ring)
  part(ring, 0, 0.071, 0, 4, 4, 1, material(c, 1, 1), quad).rotation.x = -Math.PI / 2
  const m = material(c, 2.45)
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    part(ring, Math.sin(a) * 1.35, 0.083, Math.cos(a) * 1.35, 0.63, 0.056, 0.094, m).rotation.y = a
  }
  part(ring, 0, 1.94, 0, 1.24, 3.54, 1, material(c, 0.54, 2), quad)
  const d = joint(ring, 0, 2.07, 0)
  part(d, 0, 0, 0, 0.66, 0.66, 0.22, m).rotation.z = Math.PI / 4
  part(d, 0, 0, 0, 0.44, 0.44, 0.24, 0x101329).rotation.z = Math.PI / 4
  return { ring, d }
}
export class Waypoints {
  get layer() {
    return this.group
  }
  private jobs: ReturnType<typeof marker>[]
  private flag: ReturnType<typeof marker>
  private arrow: T.Group
  private arches: T.Group[] = []
  private tags: T.Mesh[] = []
  constructor(
    private group: T.Group,
    tex: TextureFactory,
  ) {
    this.group.userData.signal = true
    this.jobs = quests.map((q) => marker(group, q.color))
    this.flag = marker(group, '#d6ff53')
    this.arrow = joint(group, 0, 0, 0)
    for (let i = 0; i < quests.length; i++)
      this.jobs[i].ring.position.set(
        quests[i].x,
        surfaceY(quests[i].x, quests[i].z) + floorAt(quests[i].x, quests[i].z),
        quests[i].z,
      )
    for (let i = 0; i < 8; i++) {
      const p = gates[i],
        g = joint(group, p.x, surfaceY(p.x, p.z), p.z)
      this.arches.push(g)
      for (let s of [-1, 1]) {
        const v = i % 2 ? '#fc4fb1' : '#25ffe4'
        part(g, s * 3.29, 1.94, 0, 0.105, 3.82, 0.12, material(v, 3))
        part(g, s * 3.29, 1.94, 0, 2.38, 4.7, 1, material(v, 0.67, 1), quad)
        part(g, s * 3.29, 0.068, 0, 7, 7, 1, material(v, 0.8, 1), quad).rotation.x = -Math.PI / 2
        part(g, s * 3.29, 0.2, 0, 0.39, 0.34, 0.39, 0x190e30, cylinder)
      }
      part(g, 0, 3.88, 0, 6.73, 0.12, 0.14, material(0xffffae, 2))
    }
    for (let i = 0; i < 4; i++) {
      const q = posters[i]
      const m = part(group, q.x, surfaceY(q.x, q.z) + 0.79, q.z, 2.43, 0.07, 1.89, tex.tags[i])
      this.tags.push(m)
    }
    for (let s of [-1, 1]) {
      const m = part(this.arrow, s * 0.102, 0, 0.01, 0.09, 0.078, 0.35, material(0xd8ff54, 2))
      m.rotation.y = s * 0.63
    }
    part(this.arrow, 0, 0, 0.16, 0.09, 0.078, 0.34, material(0xd8ff54, 2))
  }
  update(m: MissionManager, t: number, title: boolean) {
    this.group.visible = !title
    if (title) return
    for (let i = 0; i < 5; i++) {
      const { ring, d } = this.jobs[i]
      ring.visible = m.id < 0
      d.rotation.y = t * 1.5 + i
      d.position.y = 2.2 + 0.2 * Math.sin(3 * t + i)
    }
    for (let i = 0; i < 8; i++) this.arches[i].visible = m.id === 2 && i >= m.stage && !m.result
    for (let i = 0; i < 4; i++) this.tags[i].visible = m.id === 4 && !!(m.mask & (1 << i))
    const to = m.to,
      p = m.player
    this.flag.ring.visible = !!to && m.id >= 0 && m.id !== 2
    this.arrow.visible = !!to && (to.x - p.x) ** 2 + (to.z - p.z) ** 2 > 3.24
    if (to) {
      this.flag.ring.position.set(to.x, surfaceY(to.x, to.z) + floorAt(to.x, to.z), to.z)
      this.flag.d.visible = (to.x - p.x) ** 2 + (to.z - p.z) ** 2 > 16
      this.flag.d.rotation.y = t * 1.64
      this.flag.d.position.y = 2 + 0.22 * Math.sin(t * 2.9)
      this.arrow.position.set(p.x, surfaceY(p.x, p.z) + p.y + 2.47 + 0.054 * Math.sin(4 * t), p.z)
      this.arrow.rotation.set(0.74, -Math.atan2(to.x - p.x, p.z - to.z), 0, 'YXZ')
    }
  }
}
