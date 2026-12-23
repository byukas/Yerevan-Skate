import * as T from 'three'
import { sheet, tex, type Pen, type TextureFactory } from './TextureFactory'
import { Batch, cube, quad } from './Primitives'
import { surfaceY } from './Kentron'
import { shownAt, type Bay, type Tenant } from './Frontages'

import { backdrop, casing as recess, illustratedBackdrop, portraitFor } from './CascadePilot'
import { shopRoom } from './ShopRooms'
import { trim, portraitTrim } from './ShopGlass'
type ChangingDisplay = {
  local: T.Matrix4
  geometry: (tenant: Tenant) => T.BufferGeometry
  material: (tenant: Tenant) => T.MeshStandardMaterial
}
const sunlight = new WeakMap<T.MeshStandardMaterial, T.MeshStandardMaterial>()
function inDay(m: T.MeshStandardMaterial) {
  let result = sunlight.get(m)
  if (!result) {
    // Shared panels are children of SignPool's self-lit layer; match the
    // static retail conversion in SunlitMaterials without mutating either.
    result = m.clone()
    result.emissiveMap = null
    result.emissiveIntensity = 0.08
    sunlight.set(m, result)
  }
  return result
}
export type Plate = {
  tenants: Tenant[]
  matrix: T.Matrix4
  blade: boolean
  w: number
  h: number
  score: number
  changing?: ChangingDisplay
}

// Every printed face sits on a three-dimensional metal frame. The two faces
// of a projecting sign have opposite normals and read correctly in both directions.
export function installSigns(
  batch: Batch,
  list: Plate[],
  bay: Bay,
  x: number,
  z: number,
  ang: number,
  w: number,
  H: number,
  deli: boolean,
  windows?: { wall: Batch; tx: TextureFactory; close?: Batch },
) {
  const u = Math.cos(ang),
    v = -Math.sin(ang)
  const y = surfaceY(x, z)
  const put = (
    a: number,
    h: number,
    d: number,
    width: number,
    height: number,
    depth: number,
    col: number,
  ) => {
    const X = x + u * a - v * d,
      Z = z + v * a + u * d
    batch.put(X, h + y - surfaceY(X, Z), Z, width, height, depth, col, cube, ang)
  }
  const face = (
    a: number,
    h: number,
    d: number,
    width: number,
    height: number,
    rot: number,
    tenants: Tenant[],
    blade = false,
  ) => {
    const matrix = new T.Matrix4()
      .makeRotationY(ang + rot)
      .scale(new T.Vector3(width, height, 1))
      .setPosition(x + u * a - v * d, y + h, z + v * a + u * d)
    const item: Plate = { tenants, matrix, blade, w: width, h: height, score: 0 }
    list.push(item)
    return item
  }
  const width = (w - 0.32) / bay.plates.length
  const h = Math.min(1.3, H * 0.285)
  const center = Math.min(4.51, H - 0.08) - h / 2 + (deli ? 0.072 : 0)
  // Stay slightly proud of window cornices. A recessed market has a striped
  // projecting awning below it; keep the type above the highest canvas edge.
  const depth = deli ? 0.39 : 0.255
  const casing = 0x231d2b
  for (let i = 0; i < bay.plates.length; i++) {
    const a = (i - (bay.plates.length - 1) / 2) * width
    put(a, center, depth / 2, width - 0.05, h + 0.055, depth, casing)
    const tenants = bay.plates[i]
    const item = face(a, center, depth + 0.026, width - 0.14, h, 0, tenants)
    if (!windows) continue
    const { wall, tx } = windows
    // Split the ground storey at the same boundaries as its signs. Anchor
    // every strip to the elevation of the wall, not the nearby sloping street.
    const count = bay.plates.length
    const edge = ((i - (count - 1) / 2) * w) / count
    const along = w / count + 0.014
    const wide = w / count >= 10.7
    const geometry = (t: Tenant) => shopRoom(t.interior, wide)
    const storey = Math.min(4.53, H)
    const make = (d: number) =>
      new T.Matrix4()
        .makeRotationY(ang)
        .scale(new T.Vector3(along, storey + 0.35, 1))
        .setPosition(x + u * edge - v * d, y + storey * 0.5 - 0.17, z + v * edge + u * d)
    const d = deli ? -0.28 : -0.006
    const photographed = tenants.some(portraitFor)
    if (windows.close) {
      const frame = (photographed ? portraitTrim : trim)[Number(wide)]
      windows.close.matrix(tx.bronze, frame.frame, make(d))
      windows.close.matrix(tx.shopGlass, frame.glass, make(d))
    }
    const first = tenants[0]
    if (photographed) {
      const mount = make(d)
      const trimMaterial = tx.window('neutral', 0)
      const image = backdrop(along, storey + 0.35)
      wall.matrix(trimMaterial, recess, mount)
      if (tenants.length === 1) {
        wall.matrix(portraitFor(first)!, image, mount)
      } else {
        // When a name leaves the active pool, a neutral room takes over.
        // Put it 13 mm behind the rotating panel, still inside the returns.
        const empty = portraitFor({ id: '', tone: 0, interior: 'neutral' })
        wall.matrix(empty ?? trimMaterial, empty ? image : illustratedBackdrop, make(d - 0.013))
        item.changing = {
          local: item.matrix.clone().invert().multiply(mount),
          geometry: (t) => (portraitFor(t) ? image : illustratedBackdrop),
          material: (t) => portraitFor(t) ?? tx.window(t.interior, t.tone),
        }
      }
      continue
    }
    const paint = (t: Tenant) => tx.window(t.interior, t.tone)
    if (tenants.length === 1 || tenants.every((t) => paint(t) === paint(first))) {
      wall.matrix(paint(first), geometry(first), make(d))
    } else {
      // A neutral backing remains when this changing sign is outside the
      // active pool. Never leave one tenant's stock under another's name.
      wall.matrix(tx.window('neutral', 0), shopRoom('neutral', wide).userData.distant, make(d - 1.98))
      item.changing = { local: item.matrix.clone().invert().multiply(make(d)), geometry, material: paint }
    }
  }
  if (!bay.blade || H < 6.65) return
  const at = -w * 0.39
  const y0 = 5.55
  put(at, y0 + 1.03, 1.59, 0.124, 0.113, 3.21, casing)
  for (const off of [0.56, 2.8]) put(at, y0 + 0.91, off, 0.066, 0.3, 0.078, 0xb9976b)
  put(at, y0, 1.697, 0.176, 1.63, 2.98, 0x191929)
  const featured = bay.plates[0]
  for (const dir of [-1, 1])
    face(at + dir * 0.108, y0, 1.697, 2.91, 1.56, dir * Math.PI * 0.5, featured, true)
}

const inks = [
  ['#481e24', '#ffedc4', '#d49561'],
  ['#152d38', '#ebefec', '#8eb9bb'],
  ['#19322b', '#f5e7c9', '#a2b797'],
  ['#3b222f', '#ffeada', '#d2a289'],
  ['#42241b', '#ffe3b6', '#d9a568'],
  ['#191d2c', '#fbe4bb', '#cea06b'],
  ['#163834', '#e8eee0', '#a2c8ae'],
  ['#292538', '#f8eddb', '#a69cba'],
]
const groupTone = { coffee: 4, food: 0, bar: 3, shop: 1, art: 5, service: 6, stay: 7, work: 2 }
export function lettering(name: string, aspect: number) {
  if (name.length < (aspect < 3 ? 8 : Math.max(14, aspect * 2.5))) return [name]
  let best = Math.abs(name.length),
    i = 0
  for (let j = 1; j < name.length; j++) {
    const score = Math.abs(j - name.length / 2)
    if (name[j] === ' ' && score < best) {
      i = j
      best = score
    }
  }
  return i ? [name.slice(0, i), name.slice(i + 1)] : [name]
}
function print(c: Pen, p: Tenant, aspect: number) {
  const w = c.canvas.width,
    h = c.canvas.height
  const [base, light, edge] = inks[(groupTone[p.group] + (p.tone % 3 === 0 ? 3 : 0)) % inks.length]
  c.fillStyle = base
  c.fillRect(0, 0, w, h)
  const brass = p.tone % 4 === 1
  const face =
    brass && aspect > 3 ? 'Georgia, "Noto Serif Armenian", serif' : 'Arial, "Noto Sans Armenian", sans-serif'
  const gradient = c.createLinearGradient(0, 0, 0, h)
  gradient.addColorStop(0, '#ffffff28')
  gradient.addColorStop(0.47, '#fffaf600')
  gradient.addColorStop(1, '#0403176b')
  c.fillStyle = gradient
  c.fillRect(0, 0, w, h)
  c.lineWidth = brass ? 2 : 1.6
  c.strokeStyle = edge
  c.strokeRect(3, 3, w - 6, h - 6)
  const lines = lettering(p.name, aspect)
  const size = lines.length > 1 ? h * 0.415 : h * 0.76
  c.fillStyle = light
  c.textBaseline = 'middle'
  c.textAlign = 'center'
  c.font = (brass ? 'bold ' : '900 ') + size + 'px ' + face
  const naturalWidth = (text: string) => c.measureText(text)?.width || size * text.length * 0.6
  const physical = w / h / aspect
  const shrink = Math.min(1, ...lines.map((line) => (w - 20) / (physical * naturalWidth(line))))
  c.save()
  c.translate(w * 0.5, h * 0.52)
  c.scale(physical * shrink, Math.min(1, Math.max(0.67, Math.sqrt(shrink * 1.17))))
  c.shadowColor = edge
  c.shadowBlur = brass ? 0 : 3
  for (let i = 0; i < lines.length; i++) {
    const y = (i - (lines.length - 1) * 0.5) * size
    c.fillText(lines[i], 0, y)
  }
  c.restore()
}

// Bounded, reusable textures. Repainting only on a tenant change avoids
// generating a GPU/WASM texture for every business visited in a long session.
type Slot = {
  pen: Pen
  map: T.Texture
  plane: T.Mesh
  face?: Plate
  text?: Tenant
  display?: T.Mesh
  day?: boolean
}
export const capacity = 44
export class SignPool {
  private slots: Slot[] = []
  private mounts: Plate[] = []
  private active: Plate[] = []
  private chosen = new Set<Plate>()
  private bound = new Map<Plate, Slot>()
  private frustum = new T.Frustum()
  private vp = new T.Matrix4()
  private bounds = new T.Sphere()
  private layer = new T.Group()
  constructor(group: T.Group) {
    this.layer.name = 'OSM • вывески'
    this.layer.userData.signal = true
    group.add(this.layer)
    for (let i = 0; i < capacity; i++) {
      const pen = sheet(448, 96)
      const map = tex(pen)
      map.wrapS = map.wrapT = T.ClampToEdgeWrapping
      map.userData.lettering = true
      const m = new T.MeshBasicMaterial({ map, toneMapped: false })
      m.userData.range = 69
      const plane = new T.Mesh(quad, m)
      plane.matrixAutoUpdate = false
      plane.visible = false
      plane.userData.reflect = true
      this.layer.add(plane)
      this.slots.push({ pen, map, plane })
    }
  }
  show(faces: Plate[]) {
    this.mounts = faces
  }
  update(camera: T.Camera, t: number, day = false) {
    const eye = camera.position,
      active = this.active
    this.frustum.setFromProjectionMatrix(
      this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    active.length = 0
    for (const item of this.mounts) {
      const e = item.matrix.elements
      const dx = eye.x - e[12],
        dy = eye.y - e[13],
        dz = eye.z - e[14]
      const front = dx * e[8] + dz * e[10]
      if (front <= 0.02) continue
      const dist = dx * dx + dy * dy + dz * dz
      if (dist > (item.blade ? 45 * 45 : 65 * 65)) continue
      this.bounds.center.set(e[12], e[13], e[14])
      this.bounds.radius = (item.w + item.h) * 0.5
      if (!this.frustum.intersectsSphere(this.bounds)) continue
      item.score = dist * (item.blade ? 1.15 : 1)
      active.push(item)
    }
    if (active.length > capacity) {
      active.sort((a, b) => a.score - b.score)
      active.length = capacity
    }
    this.chosen.clear()
    for (const plate of active) this.chosen.add(plate)
    for (const [plate, slot] of this.bound) {
      if (this.chosen.has(plate)) continue
      this.bound.delete(plate)
      slot.plane.visible = false
      slot.face = undefined
    }
    for (const item of active) {
      let slot = this.bound.get(item)
      if (!slot) {
        slot = this.slots.find((q) => !q.face)!
        this.bound.set(item, slot)
        slot.face = item
        slot.plane.matrix.copy(item.matrix)
        slot.plane.matrixWorldNeedsUpdate = true
        slot.plane.visible = true
        if (slot.display) slot.display.visible = false
        slot.text = undefined
      }
      const tenant = shownAt(item.tenants, t)
      if (item.changing && (slot.text !== tenant || slot.day !== day)) {
        const { local, material } = item.changing
        const geometry = item.changing.geometry(tenant)
        const m = material(tenant)
        if (!slot.display) {
          slot.display = new T.Mesh(geometry, m)
          slot.display.matrixAutoUpdate = false
          slot.plane.add(slot.display)
        }
        const pane = slot.display
        pane.geometry = geometry
        pane.material = day ? inDay(m) : m
        pane.matrix.copy(local)
        pane.matrixWorldNeedsUpdate = true
        pane.userData.osmId = tenant.id
        pane.visible = true
        slot.day = day
      }
      if (slot.text !== tenant) {
        slot.text = tenant
        print(slot.pen, tenant, item.w / item.h)
        slot.plane.name = tenant.name
        slot.plane.userData.osmId = tenant.id
        slot.map.needsUpdate = true
      }
    }
  }
}
