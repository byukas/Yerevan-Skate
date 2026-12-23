import * as T from 'three'
import { cube, quad, material, type Paint, Batch } from './Primitives'
import { sheet, tex, type Pen } from './TextureFactory'
import { fleet as cars, type Vehicle as Car, surfaceY } from './Kentron'

type Section = [number, number, number, number]
const ring = [
  [-0.81, 0],
  [0.81, 0],
  [0.96, 0.14],
  [1, 0.33],
  [1, 0.73],
  [0.95, 0.89],
  [0.8, 0.98],
  [0, 1],
  [-0.8, 0.98],
  [-0.95, 0.89],
  [-1, 0.73],
  [-1, 0.33],
  [-0.96, 0.14],
]
/** Sweep a rounded, variable-width mould along the car's longitudinal axis.
 * The UVs carry a procedural overhead softbox reflection and belt-line fillet.
 */
function mould(frames: Section[], coarse = false) {
  const corners = coarse ? [0, 1, 3, 5, 7, 9, 11] : ring.map((_, i) => i)
  const p = [],
    uv = [],
    index = [],
    N = corners.length
  for (let j = 0; j < frames.length; j++) {
    const [z, r, b, t] = frames[j]
    for (let i = 0; i < N; i++) {
      const [x, y] = ring[corners[i]]
      p.push(x * r, b + y * (t - b), z)
      uv.push(0.5 + z, Math.abs(7 - corners[i]) / 7)
      const a = j * N + i,
        d = j * N + ((i + 1) % N)
      if (j + 1 < frames.length) index.push(a, d, a + N, d, d + N, a + N)
      if (j === 0 && i > 0 && i < N - 1) {
        const f = N * (frames.length - 1)
        index.push(0, i + 1, i, f, f + i, f + i + 1)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  if (!coarse)
    g.userData.distant = mould(
      [frames[0], frames[3], frames[frames.length - 4], frames[frames.length - 1]],
      true,
    )
  return g
}
const hull = mould([
  [-0.5, 0.331, -0.31, 0.12],
  [-0.486, 0.426, -0.4, 0.238],
  [-0.454, 0.471, -0.48, 0.302],
  [-0.38, 0.5, -0.49, 0.426],
  [-0.24, 0.49, -0.49, 0.5],
  [-0.04, 0.486, -0.5, 0.47],
  [0.21, 0.488, -0.5, 0.488],
  [0.33, 0.5, -0.49, 0.5],
  [0.443, 0.49, -0.482, 0.42],
  [0.488, 0.438, -0.406, 0.36],
  [0.5, 0.31, -0.314, 0.228],
])
const cabin = mould([
  [-0.5, 0.44, -0.5, -0.453],
  [-0.394, 0.481, -0.49, -0.088],
  [-0.254, 0.49, -0.486, 0.337],
  [-0.198, 0.49, -0.48, 0.432],
  [-0.137, 0.49, -0.48, 0.48],
  [0.13, 0.49, -0.48, 0.455],
  [0.204, 0.49, -0.48, 0.349],
  [0.31, 0.479, -0.48, 0.034],
  [0.5, 0.437, -0.49, -0.435],
])
const tyre = new T.CylinderGeometry(0.5, 0.5, 1, 12)
const lens = new T.SphereGeometry(0.5, 6, 4)
// The longitudinal UV of the cabin is shared by the two halves of the car.
// Fit an interior, window trims and light strips to that sweep, not the view.
// Only the highlight changes with the lights, using the normal Three material.
function windows(c: Pen) {
  const rect = (colour: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = colour
    c.fillRect(x, y, w, h)
  }
  // Side glass, rubber edging, two seats and a chrome lip.
  const side = c.createLinearGradient(0, 39, 0, 94)
  side.addColorStop(0, '#111523')
  side.addColorStop(0.57, '#192232')
  side.addColorStop(0.88, '#334762')
  side.addColorStop(1, '#141a28')
  c.fillStyle = side
  c.fillRect(0, 0, 128, 96)
  for (const x of [48, 86]) {
    rect('#101422', x - 10, 28, 22, 31)
    rect('#121725', x - 6, 53, 13, 19)
    rect('#6c7a8b86', x - 5, 71, 11, 1)
  }
  for (const x of [26, 41, 96]) {
    const g = c.createLinearGradient(x - 8, 0, x + 13, 0)
    g.addColorStop(0, '#bbcde800')
    g.addColorStop(0.6, '#aec8df47')
    g.addColorStop(1, '#edf2ff00')
    c.fillStyle = g
    c.fillRect(x - 8, 7, 21, 86)
  }
  rect('#0e1221', 60, 13, 6, 76)
  rect('#8094a8', 0, 35, 128, 1.5)
  rect('#0b101b', 0, 36, 128, 3)
  // x=0 is the bottom of the front glass; y=128 is its centreline.
  for (let rear = 0; rear <= 1; rear++) {
    c.save()
    if (rear) {
      c.translate(128, 0)
      c.scale(-1, 1)
    }
    const glass = c.createLinearGradient(1, 0, 38, 0)
    glass.addColorStop(0, '#0e1020')
    glass.addColorStop(0.18, '#202a3c')
    glass.addColorStop(0.72, '#435671')
    glass.addColorStop(1, '#263044')
    c.fillStyle = glass
    c.fillRect(0, 88, 38, 40)
    rect('#1a1d29', 3, 92, 15, 28)
    c.fillStyle = '#141927'
    c.beginPath()
    c.roundRect(11, 99, 12, 15, 4)
    c.fill()
    rect('#ffffff47', 22, 101, 1, 10)
    rect('#0a101e', 0, 90, 4, 38)
    rect('#050913', 0, 88, 37, 2.25)
    rect('#93a9c444', 3, 90, 29, 1.5)
    const reflection = c.createLinearGradient(0, 92, 19, 128)
    reflection.addColorStop(0, '#ecf4ff03')
    reflection.addColorStop(0.24, '#b3c6e31c')
    reflection.addColorStop(0.49, '#a1c7ec71')
    reflection.addColorStop(0.61, '#b5d4ee11')
    reflection.addColorStop(1, '#9cc1e516')
    c.fillStyle = reflection
    c.fillRect(4, 90, 34, 38)
    if (!rear) {
      rect('#101722', 24, 121, 5, 7)
      rect('#172236', 25, 122, 3, 6)
      rect('#0d111e', 28, 126, 9, 2)
      c.beginPath()
      c.moveTo(3, 124)
      c.lineTo(8, 97)
      c.strokeStyle = '#0f1120'
      c.lineWidth = 1.2
      c.stroke()
    } else {
      for (let j = 0; j < 6; j++) rect('#ffd3be2c', 7 + 4 * j, 90, 0.8, 38)
      rect('#cf3330', 4, 121, 2, 7)
    }
    c.restore()
  }
}

// A curved lamp bezel with twin projector lenses. Each replaces a group of
// low-poly balls with a single masked card in the existing instance pool.
function optics(rear: boolean) {
  const c = sheet(128, 64)
  const box = (x: number, y: number, w: number, h: number, r: number, colour: string) => {
    c.fillStyle = colour
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  box(1, 4, 126, 56, 25, '#111320')
  box(4, 7, 120, 49, 21, rear ? '#771a24' : '#8d8a85')
  box(7, 10, 114, 42, 19, rear ? '#520c19' : '#232538')
  if (rear) {
    box(10, 15, 108, 30, 14, '#ad1d24')
    box(14, 18, 100, 12, 6, '#fa3e33')
    box(16, 19, 95, 4, 2, '#ff9360')
    box(27, 36, 75, 4, 2, '#e5b59a')
  } else
    for (const x of [38, 89]) {
      const g = c.createRadialGradient(x, 30, 0, x, 30, 23)
      g.addColorStop(0, '#fffefa')
      g.addColorStop(0.36, '#fff9e1')
      g.addColorStop(0.51, '#ffe7b2')
      g.addColorStop(0.73, '#c8a580')
      g.addColorStop(0.81, '#faf2d7')
      g.addColorStop(1, '#393139')
      c.fillStyle = g
      c.beginPath()
      c.arc(x, 31, 22, 0, Math.PI * 2)
      c.fill()
    }
  box(26, 9, 76, 2, 1, '#fff8dfa3')
  const map = tex(c)
  const m = new T.MeshStandardMaterial({
    map,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: rear ? 1.4 : 2.25,
    alphaTest: 0.45,
    roughness: 0.19,
    metalness: 0.2,
  })
  m.userData.range = 51
  m.userData.reflect = true
  m.userData.skin = 'optics'
  return m
}
function radiator() {
  const c = sheet(128, 64)
  c.fillStyle = '#111524'
  c.fillRect(0, 0, 128, 64)
  for (let j = 4; j < 127; j += 5) {
    c.fillStyle = '#363a43'
    c.fillRect(j, 4, 1.15, 56)
  }
  for (let y = 1; y < 64; y += 15) {
    c.fillStyle = '#494647'
    c.fillRect(0, y, 128, 5)
    c.fillStyle = '#bdb6ab'
    c.fillRect(0, y, 128, 2)
  }
  c.strokeStyle = '#b9ad93'
  c.lineWidth = 3
  c.strokeRect(1, 2, 126, 60)
  const m = new T.MeshStandardMaterial({ map: tex(c), roughness: 0.35, metalness: 0.44 })
  m.userData.range = 32
  return m
}
function finish(base: number, glass = false) {
  const c = sheet(128, 128)
  c.fillStyle = '#' + base.toString(16).padStart(6, '0')
  c.fillRect(0, 0, 128, 128)
  const grad = c.createLinearGradient(0, 0, 0, 128)
  for (const [stop, col] of (glass
    ? [
        [0, '#15243ca6'],
        [0.21, '#0b1224'],
        [0.39, '#293c59'],
        [0.57, '#60778e'],
        [0.59, '#24364c'],
        [0.7, '#182339'],
        [0.91, '#64758a'],
        [1, '#19283a'],
      ]
    : [
        [0, '#01020cd9'],
        [0.21, '#120b155a'],
        [0.38, '#0b071524'],
        [0.414, '#dce4f96f'],
        [0.439, '#251a2212'],
        [0.54, '#471d190b'],
        [0.62, '#fff8dc9f'],
        [0.643, '#eeefff33'],
        [0.84, '#090f2a24'],
        [1, '#ebe3ef65'],
      ]) as [number, string][])
    grad.addColorStop(stop, col)
  c.fillStyle = grad
  c.fillRect(0, 0, 128, 128)
  if (glass) windows(c)
  else {
    // Clear-coat highlights and door gaps are part of the finish, not extra geometry.
    const g = c.createLinearGradient(0, 0, 128, 0)
    for (const [u, c] of [
      [0, '#16152872'],
      [0.05, '#edf6ff41'],
      [0.23, '#0e11231d'],
      [0.42, '#8cabd034'],
      [0.74, '#07132b33'],
      [0.93, '#ffe1c039'],
      [1, '#1e101c69'],
    ] as [number, string][])
      g.addColorStop(u, c)
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
    c.fillStyle = '#26172969'
    for (const x of [35, 65, 93]) c.fillRect(x, 18, 1, 62)
    c.fillStyle = '#ffffff55'
    c.fillRect(14, 82, 101, 1)
    for (const [x, y] of [
      [22, 68],
      [100, 54],
    ]) {
      const s = c.createRadialGradient(x, y, 0, x, y, 14)
      s.addColorStop(0, '#ffda9baf')
      s.addColorStop(1, '#ffa83500')
      c.fillStyle = s
      c.fillRect(x - 16, y - 16, 32, 32)
    }
  }
  const m = new T.MeshStandardMaterial({
    map: tex(c),
    roughness: glass ? 0.15 : 0.26,
    metalness: glass ? 0.29 : 0.39,
  })
  m.userData.reflect = true
  m.userData.skin = glass ? 'glass' : 'vehicle'
  m.userData.range = 91
  return m
}
function alloy() {
  const c = sheet(128, 128)
  c.translate(64, 64)
  const disc = (r: number, col: string) => {
    c.fillStyle = col
    c.beginPath()
    c.arc(0, 0, r, 0, Math.PI * 2)
    c.fill()
  }
  disc(64, '#0c0d17')
  disc(51, '#1a1f2a')
  disc(46, '#c0bcb0')
  disc(41, '#2b303b')
  for (let k = 0; k < 10; k++) {
    c.fillStyle = '#abaeaf'
    c.fillRect(-3, -43, 6, 41)
    c.rotate(Math.PI / 5)
  }
  disc(14, '#d5d9dd')
  disc(8, '#55505a')
  const m = new T.MeshStandardMaterial({ map: tex(c), alphaTest: 0.45, metalness: 0.4, roughness: 0.34 })
  m.userData.range = 36
  return m
}
function plaque(s: string, top: boolean) {
  const c = sheet(128, 64)
  c.fillStyle = top ? '#ffecb2' : '#c7b89b'
  c.fillRect(0, 0, 128, 64)
  c.fillStyle = '#1e1c1b'
  c.font = '900 ' + (top ? 48 : 27) + 'px sans-serif'
  c.textAlign = 'center'
  c.fillText(s, 64, top ? 48 : 45, 119)
  if (!top) {
    c.font = 'bold 11px sans-serif'
    c.fillText('YEREVAN', 64, 16)
  }
  const m = new T.MeshStandardMaterial({
    map: tex(c),
    roughness: 0.4,
    emissiveMap: tex(c),
    emissive: 0xffffff,
    emissiveIntensity: top ? 1.5 : 0.17,
  })
  m.userData.range = top ? 67 : 31
  return m
}
type Entry = { car: Car; local: T.Matrix4; zone: number; mark: number; light: boolean }
/** Keep one dynamic instanced batch per part, not one draw call per wheel. */
export class MotorPool {
  private rows: { mesh: T.InstancedMesh; parts: Entry[] }[] = []
  private bases = cars.map(() => new T.Matrix4())
  private seen = new Map<Car, T.Matrix4>()
  private world = new T.Matrix4()
  private offset = new T.Matrix4()
  private bent = new T.Matrix4()
  private pivot = new T.Matrix4()
  constructor(parent: T.Group) {
    const paint = [0xf0a226, 0x22354a, 0x812530, 0x45546f, 0xd8d6ce].map((c) => finish(c))
    const glass = finish(0x172132, true),
      rim = alloy(),
      headlamp = optics(false),
      tail = optics(true),
      grille = radiator(),
      taxi = plaque('TAXI', true),
      plate = plaque('77 EV 027', false)
    const bins = new Map<string, { geo: T.BufferGeometry; mat: T.Material; parts: Entry[] }>()
    const brake = material(0xff3027, 4.7)
    const ink = 0x101422,
      chrome = 0xaba9a4
    const build = (c: Car) => {
      const p = (
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
        d: number,
        v: Paint,
        geo: T.BufferGeometry = cube,
        ry = 0,
        rx = 0,
        rz = 0,
        mark = 0,
      ) => {
        const mat = material(v),
          key = geo.id + ':' + mat.uuid
        let row = bins.get(key)
        if (!row) {
          row = { geo, mat, parts: [] }
          bins.set(key, row)
        }
        const local = new T.Matrix4()
          .makeRotationFromEuler(new T.Euler(rx, ry, rz, 'YXZ'))
          .scale(new T.Vector3(w, h, d))
          .setPosition(x, y, z)
        row.parts.push({
          car: c,
          local,
          zone: z < -1.94 ? -1 : z > 1.94 ? 1 : 0,
          mark,
          light:
            v === headlamp || v === tail || v === brake || (geo === quad && y < 0.075 && Math.abs(z) > 2.2),
        })
      }
      const body = paint[c.paint],
        tax = c.paint === 0
      p(0, 0.585, 0, 1.864, 0.766, 4.25, body, hull)
      p(0, 1.16, 0.12, 1.793, 0.65, 2.99, glass, cabin)
      p(0, 1.451, 0.102, 1.546, 0.096, 1.42, body, hull)
      if (tax) p(0, 1.635, 0.078, 0.86, 0.276, 0.329, taxi)
      const light = material(0xffefca, 3.7)
      for (const s of [-1, 1]) {
        for (const z of [-1.374, 1.371]) {
          p(s * 0.872, 0.374, z, 0.736, 0.244, 0.736, 0x0b0c14, tyre, 0, 0, Math.PI / 2)
          p(s * 0.999, 0.374, z, 0.717, 0.717, 1, rim, quad, (s * Math.PI) / 2)
        }
        p(s * 0.889, 0.898, 0.055, 0.044, 0.033, 2.797, chrome)
        p(s * 0.865, 1.132, 0.11, 0.066, 0.579, 0.109, ink, cube, 0, 0, s * 0.12)
        p(s * 0.821, 1.157, -0.886, 0.058, 0.063, 1.176, body, cube, 0, -0.52)
        p(s * 0.823, 1.159, 1.162, 0.09, 0.07, 1.191, body, cube, 0, 0.54)
        p(s * 0.957, 1.033, -0.763, 0.253, 0.144, 0.219, body, lens)
        p(s * 0.921, 0.781, 0.228, 0.032, 0.042, 0.239, chrome)
        p(s * 0.61, 0.635, -2.112, 0.471, 0.214, 1, headlamp, quad, Math.PI - s * 0.28)
        p(s * 0.651, 0.704, 2.096, 0.5, 0.208, 1, tail, quad, s * 0.255)
        p(s * 0.51, 0.399, -2.063, 0.186, 0.082, 0.041, light)
        p(s * 0.614, 0.064, -3.45, 1.48, 4.9, 1, material(0xffdfb1, 0.39, 1), quad, 0, -Math.PI / 2)
        p(s * 0.628, 0.064, 2.51, 0.77, 2.58, 1, material(0xe92826, 0.36, 1), quad, 0, -Math.PI / 2)
      }
      for (const side of [-1, 1]) {
        p(side * 0.938, 0.86, -0.27, 0.086, 0.53, 1.07, body, cube, 0, 0, 0, side * 5)
        p(side * 0.933, 1.18, -0.25, 0.041, 0.32, 0.98, glass, cube, 0, 0, 0, side * 5)
        p(side * 0.985, 0.99, 0.11, 0.029, 0.028, 0.19, chrome, cube, 0, 0, 0, side * 5)
      }
      // The undamaged model costs no instance for those shared dark/silver decal slivers.
      p(-0.33, 0.9, -1.36, 0.82, 0.11, 0.56, body, cube, 0.13, -0.17, -0.09, 3)
      p(-0.34, 0.87, -1.51, 0.71, 0.03, 0.046, ink, cube, -0.26, 0, 0.09, 1)
      p(0.59, 0.83, -1.4, 0.18, 0.027, 0.69, chrome, cube, -0.13, -0.14, 0, 1)
      p(0.31, 0.86, 1.49, 0.72, 0.027, 0.062, ink, cube, 0.16, 0.06, 0, 2)
      p(0.19, 0.74, 2.12, 0.98, 0.075, 0.054, ink, cube, -0.14, 0, 0.13, 2)
      for (const sign of [-1, 1]) {
        p(sign * 0.94, 0.76, -0.28, 0.022, 0.048, 1.24, ink, cube, 0, 0.16, 0, 4)
        p(sign * 0.941, 0.71, -0.28, 0.023, 0.022, 0.98, chrome, cube, 0, 0.16, 0, 4)
      }
      p(0, 0.515, -2.143, 0.722, 0.258, 1, grille, quad, Math.PI)
      p(0, 0.973, 1.651, 0.79, 0.062, 0.079, brake)
      for (const s of [-1, 1]) p(s * 0.635, 0.704, 2.127, 0.38, 0.083, 0.03, brake, cube, s * 0.255)
      p(0, 0.491, 2.15, 0.452, 0.213, 0.037, plate)
      p(0, 0.336, -2.145, 0.422, 0.195, 0.052, plate)
      p(0, 0.345, 2.104, 1.193, 0.04, 0.078, chrome)
      p(0, 0.064, 0, 3.46, 6.48, 1, material(0x030717, 1.3, 3), quad, 0, -Math.PI / 2)
    }
    for (const c of cars) build(c)
    for (const row of bins.values()) {
      const mesh = new T.InstancedMesh(row.geo, row.mat, row.parts.length)
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.userData.reflect = !!(row.mat.userData.reflect || (row.mat.userData.power && !row.mat.transparent))
      mesh.receiveShadow = true
      parent.add(mesh)
      this.rows.push({ mesh, parts: row.parts })
    }
  }
  tick(cam: T.Camera) {
    const v = cam.matrixWorldInverse.elements
    this.seen.clear()
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]
      if (!c.live) continue
      const y = surfaceY(c.x, c.z)
      if (
        c.x * v[2] + y * v[6] + c.z * v[10] + v[14] > 8 ||
        (c.x - cam.position.x) ** 2 + (c.z - cam.position.z) ** 2 > 74 ** 2
      )
        continue
      const sx = Math.sin(c.angle),
        sz = Math.cos(c.angle)
      const tilt = Math.atan((surfaceY(c.x - sx, c.z - sz) - surfaceY(c.x + sx, c.z + sz)) * 0.5)
      const sag = (c.frontDamage ?? 0) * 0.056 - (c.rearDamage ?? 0) * 0.065
      this.seen.set(
        c,
        this.bases[i]
          .makeRotationFromEuler(new T.Euler(tilt + sag, c.angle, (c.sideDamage ?? 0) * 0.038, 'YXZ'))
          .setPosition(c.x, y, c.z),
      )
    }
    for (const row of this.rows) {
      const { mesh, parts } = row
      let count = 0
      for (let i = 0; i < parts.length; i++) {
        const { car, local, zone, mark, light } = parts[i],
          base = this.seen.get(car)
        if (!base) continue
        const damage = zone === -1 ? (car.frontDamage ?? 0) : zone === 1 ? (car.rearDamage ?? 0) : 0
        if (Math.abs(mark) === 5) {
          if (!car.doorOpen || Math.sign(mark) !== car.doorSide) continue
          const side = Math.sign(mark),
            hinge = side * 0.91,
            front = -0.8
          this.offset.makeTranslation(hinge, 0, front)
          this.pivot.makeRotationY(side * car.doorOpen * 1.15)
          this.offset.multiply(this.pivot)
          this.pivot.makeTranslation(-hinge, 0, -front)
          this.bent.multiplyMatrices(this.offset.multiply(this.pivot), local)
          mesh.setMatrixAt(count++, this.world.multiplyMatrices(base, this.bent))
          continue
        }
        if (mark) {
          const severity =
            mark === 4 ? (car.sideDamage ?? 0) : mark === 2 ? (car.rearDamage ?? 0) : (car.frontDamage ?? 0)
          if (severity < (mark === 3 ? 0.45 : 0.11)) continue
        }
        if (light && (car.damage ?? 0) >= 1) continue
        if (zone && damage > 0.11) {
          const x = local.elements[12]
          if (light && x < 0 && damage > 0.53) continue
          this.offset.makeRotationY(0.09 * damage * zone)
          this.offset.setPosition(
            0.07 * damage * zone,
            -damage * (x < 0 ? 0.16 : 0.05),
            -zone * 0.26 * damage,
          )
          this.bent.multiplyMatrices(this.offset, local)
          mesh.setMatrixAt(count++, this.world.multiplyMatrices(base, this.bent))
        } else mesh.setMatrixAt(count++, this.world.multiplyMatrices(base, local))
      }
      mesh.count = count
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}
