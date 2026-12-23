import * as T from 'three'
import { station } from './South'
import { surfaceY } from './Kentron'
import { Batch, cube, cylinder, cone, material, type Paint } from './Primitives'
import { sheet, tex } from './TextureFactory'
import { Joinery } from './ShopRooms'

// Stylised kit for OSM relation 17797379, not a surveyed model. Only the
// public entrance facing the square is dressed. The actual OSM outline (and
// northern museum frontage at edge 14) still supplies the walls and contacts.
const pi = Math.PI
const terra = 0xb5775b,
  cream = 0xeac198,
  shadow = 0x714e4e,
  gold = 0xd99d56
const drum = new T.CylinderGeometry(0.5, 0.5, 1, 20)
function doorway() {
  // One small atlas for the glazed arches and the name above the entrance.
  const c = sheet(512, 256)
  c.fillStyle = '#af735c'
  c.fillRect(0, 0, 512, 256)
  for (let i = 0; i < 22; i++) {
    for (let k = 0; k < 10; k++) {
      const x = k * 25 - (i % 2) * 12.5
      c.fillStyle = ['#ca8b6a', '#c78365', '#c28a6b', '#b9795b'][(i * 7 + k * 3) % 4]
      c.fillRect(x, i * 12, 24.6, 11.6)
    }
  }
  c.save()
  c.beginPath()
  c.arc(112, 100, 84, pi, 2 * pi)
  c.lineTo(196, 256)
  c.lineTo(28, 256)
  c.closePath()
  c.clip()
  const g = c.createLinearGradient(0, 10, 0, 251)
  g.addColorStop(0, '#14223c')
  g.addColorStop(0.41, '#444459')
  g.addColorStop(0.73, '#e69750')
  g.addColorStop(0.91, '#ffcf7b')
  g.addColorStop(1, '#58332d')
  c.fillStyle = g
  c.fillRect(0, 0, 224, 256)
  for (let k = 0; k < 13; k++) {
    const a = (k * pi) / 12
    c.beginPath()
    c.moveTo(112, 100)
    c.lineTo(112 + 84 * Math.cos(a), 100 - 84 * Math.sin(a))
    c.strokeStyle = '#432f33'
    c.lineWidth = 2.2
    c.stroke()
  }
  c.strokeStyle = '#322630'
  c.fillStyle = '#3e2b30'
  for (let j = 0; j < 10; j++) c.fillRect(26 + j * 19, 100, 3.8, 158)
  for (const y of [99, 126, 153, 180, 244]) c.fillRect(23, y, 178, y === 99 ? 6 : 3)
  for (let j = 0; j < 3; j++) {
    const x = 33 + j * 54
    c.lineWidth = 5
    c.strokeRect(x, 185, 49, 71)
    c.fillStyle = '#543337'
    c.fillRect(x, 229, 49, 27)
    c.fillRect(x + 22, 183, 4, 70)
    c.fillStyle = '#ffc36a'
    c.fillRect(x + 19, 219, 10, 3)
    c.fillStyle = '#ffe78c'
    c.fillRect(x + 9, 139, 32, 3)
  }
  c.restore()
  for (const [r, col] of [
    [96, '#835145'],
    [92, '#f5c895'],
    [85, '#523843'],
  ] as const) {
    c.strokeStyle = col
    c.lineWidth = 6
    c.beginPath()
    c.moveTo(112 - r, 256)
    c.lineTo(112 - r, 100)
    c.arc(112, 100, r, pi, 2 * pi)
    c.lineTo(112 + r, 256)
    c.stroke()
  }
  c.fillStyle = '#edc697'
  c.fillRect(101, 2, 22, 19)
  c.fillStyle = '#613e38'
  c.fillRect(240, 0, 272, 58)
  c.fillStyle = '#ffe4a0'
  c.fillRect(242, 3, 267, 1.5)
  c.fillRect(242, 54, 267, 1.5)
  c.font = 'bold 40px Arial, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText('ԵՐԵՎԱՆ', 376, 30, 243)
  const map = tex(c)
  const mat = new T.MeshStandardMaterial({
    map,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: 0.9,
    roughness: 0.72,
  })
  mat.userData.skin = 'retail'
  const tile = (left: number, top: number, right: number, bottom: number) => {
    const panel = new Joinery(1, 1, 512, 256)
    panel.face(0, 0, 0, 1, 1, 0, [left, top, right, bottom])
    return panel.finish()
  }
  return { mat, arch: tile(1, 1, 223, 255), name: tile(241, 1, 511, 57) }
}

export function stationEntrance(b: Batch) {
  const { x, z, angle } = station,
    y = surfaceY(x, z),
    cs = Math.cos(angle),
    sn = Math.sin(angle)
  const { mat, arch, name } = doorway()
  const pearl = material(0xffd394, 1.75),
    glint = material(0xffca67, 2.5)
  b.frame = new T.Matrix4().makeRotationY(angle).setPosition(x, 0, z)
  const put = (
    u: number,
    h: number,
    d: number,
    w: number,
    H: number,
    D: number,
    c: Paint,
    shape: T.BufferGeometry = cube,
    rx = 0,
    rz = 0,
  ) => b.put(u, h + y - surfaceY(x + u * cs + d * sn, z - u * sn + d * cs), d, w, H, D, c, shape, 0, rx, rz)
  // Narrow relief stays on the actual facade. The projecting cornices are
  // above riding height. Preserve both public footways beneath them.
  put(0, 11.1, -0.24, 112, 22.5, 0.54, terra)
  put(0, 19.6, 0.08, 113, 0.85, 0.58, cream)
  put(0, 20.23, 0.13, 113, 0.46, 0.64, shadow)
  put(0, 20.5, 0.43, 113, 0.12, 0.13, pearl)
  put(0, 21.86, 0.14, 114, 0.69, 0.97, cream)
  put(0, 22.37, -5, 112, 0.6, 11.17, 0x795052)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const k = side * (15.7 + i * 8.84)
      put(k, 8.55, 0.08, 8.88, 17.46, 1, mat, arch)
      put(k, 17.65, 0.11, 8.7, 0.15, 0.19, pearl)
      for (const q of [-1, 1]) {
        const u = k + 3.92 * q
        put(u, 9.22, 0.11, 0.62, 17.98, 0.3, cream)
        put(u, 17.96, 0.18, 0.99, 0.51, 0.49, gold)
        put(u, 1.09, 0.14, 0.81, 2.42, 0.4, shadow)
      }
    }
    for (const shift of [8.12, 10.46]) {
      const u = shift * side
      put(u, 9.55, -0.47, 1.5, 19.2, 1.5, cream, drum)
      put(u, 18.96, 0.18, 1.89, 0.69, 0.91, gold)
      put(u, 19.46, 0.23, 2.1, 0.36, 1.17, cream)
      put(u, 0.8, -0.15, 1.93, 2, 0.77, shadow)
    }
  }
  put(0, 11.2, 0.04, 15.4, 22.6, 0.21, terra)
  put(0, 8.51, 0.19, 14.6, 17.38, 1, mat, arch)
  put(0, 18.89, 0.61, 13.46, 2.76, 1, mat, name)
  put(0, 21.35, 0.21, 22.87, 0.85, 1.9, cream)
  put(0, 22.2, 0.38, 22.22, 0.87, 2.12, shadow)
  put(0, 22.72, 0.96, 21, 0.17, 0.95, pearl)
  for (let i = -5; i <= 5; i++) put(i * 1.85, 21.78, 1.09, 0.6, 0.5, 0.71, gold)
  // Tiered central tower, warm radial badge and copper cap.
  for (const [w, h, Y, col] of [
    [17, 1.4, 23.23, terra],
    [14, 1.12, 24.43, cream],
    [11.85, 5.6, 27.53, terra],
    [12.44, 0.66, 30.57, cream],
    [12.94, 0.34, 31.06, shadow],
    [8.54, 2.15, 32.04, 0x739185],
    [7.73, 0.35, 33.25, gold],
  ])
    put(0, Y, -6.22, w, h, w, col)
  for (const side of [-1, 1]) for (const a of [3.4, 4.9]) put(a * side, 27.47, -0.26, 0.55, 5.1, 0.58, cream)
  put(0, 27.7, -0.14, 4.17, 0.5, 4.17, gold, drum, pi / 2)
  put(0, 27.7, 0.14, 3.52, 0.17, 3.52, 0x3b3943, drum, pi / 2)
  for (let i = 0; i < 12; i++) {
    const a = (i * pi) / 6
    put(1.45 * Math.sin(a), 27.7 + 1.45 * Math.cos(a), 0.33, 0.23, 0.4, 0.16, pearl, cube, 0, -a)
  }
  put(-0.4, 28, 0.42, 0.32, 1.24, 0.18, pearl, cube, 0, 0.91)
  put(0.56, 28.16, 0.42, 0.32, 1.64, 0.18, pearl, cube, 0, -0.89)
  put(0, 34.94, -6.2, 7, 3.2, 7, 0x698c81, cone)
  put(0, 39.35, -6.2, 1.34, 7.47, 1.34, glint, cone)
  put(0, 43.23, -6.2, 0.81, 1.02, 0.81, pearl, cylinder)
  b.frame = undefined
}
