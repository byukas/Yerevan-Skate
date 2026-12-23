import * as T from 'three'
import { rng } from './Map'
import { Joinery, type Tile } from './ShopRooms'
import { sheet, tex } from './TextureFactory'

// A shared alpha layer over recessed rooms, behind their outer frames. Only
// the closest sector requests it. Reflected street silhouettes and glints are
// stylised: no second scene render, no probe and no light per window.
export function windowGlass() {
  const c = sheet(384, 160),
    r = rng(891)
  const sky = c.createLinearGradient(0, 0, 0, 160)
  sky.addColorStop(0, '#1a233249')
  sky.addColorStop(0.3, '#9bcde71e')
  sky.addColorStop(0.85, '#bddeeb06')
  sky.addColorStop(1, '#17253842')
  c.fillStyle = sky
  c.fillRect(0, 0, 384, 160)
  for (let x = 0; x < 384; x += 28) {
    const y = 32 + Math.floor(68 * r())
    c.fillStyle = '#161b2b20'
    c.fillRect(x, y, 28, 153 - y)
    for (let k = 0; k < 5; k++)
      for (let i = 0; i < 2; i++) {
        c.fillStyle = r() < 0.69 ? '#11142515' : '#ffe6ad27'
        c.fillRect(x + 4 + i * 12, y + k * 16 + 3, 6, 10)
      }
  }
  for (const [x, w] of [
    [37, 5],
    [57, 23],
    [190, 3],
    [212, 37],
    [332, 19],
    [358, 4],
    [418, 12],
  ]) {
    c.fillStyle = '#d3e9ff15'
    c.beginPath()
    c.moveTo(x, 0)
    c.lineTo(x + w, 0)
    c.lineTo(x + w - 83, 160)
    c.lineTo(x - 83, 160)
    c.fill()
  }
  for (const x of [74, 250, 330]) {
    const g = c.createRadialGradient(x, 58, 0, x, 58, 30)
    g.addColorStop(0, '#ffefbd60')
    g.addColorStop(0.17, '#ffe7a338')
    g.addColorStop(1, '#ffcea000')
    c.fillStyle = g
    c.fillRect(x - 30, 28, 60, 60)
  }
  for (const x of [4, 127, 255, 334, 380]) {
    c.fillStyle = '#f5fff968'
    c.fillRect(x, 0, 0.9, 160)
    c.fillStyle = '#1b122c39'
    c.fillRect(x + 1, 0, 3, 160)
  }
  const m = new T.MeshBasicMaterial({
    map: tex(c),
    transparent: true,
    depthWrite: false,
    opacity: 0.73,
    toneMapped: false,
  })
  m.userData.fx = 6
  m.userData.power = m.opacity
  m.userData.range = 27
  return m
}
export function bronze() {
  const c = sheet(128, 128)
  const line = (x: number, w: number, ...colors: string[]) => {
    const g = c.createLinearGradient(x, 0, x + w, 0)
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
    c.fillStyle = g
    c.fillRect(x, 0, w, 128)
  }
  line(0, 32, '#1b1620', '#49312c', '#352323', '#5e3c2b', '#271b20', '#17151c')
  line(32, 32, '#221c26', '#16141e', '#251d25')
  line(64, 32, '#723620', '#ebbd7a', '#fff1c6', '#936338', '#e2af6a')
  line(96, 32, '#ffc573', '#fff1b5', '#fff9e1', '#ffd794')
  c.fillStyle = '#bd9465'
  c.fillRect(5, 0, 1.55, 128)
  c.fillStyle = '#140e1599'
  c.fillRect(23, 0, 1.6, 128)
  const fade = c.createLinearGradient(0, 0, 0, 128)
  fade.addColorStop(0, '#0f0e19a9')
  fade.addColorStop(0.58, '#ffeec70e')
  fade.addColorStop(1, '#23172259')
  c.fillStyle = fade
  c.fillRect(0, 0, 92, 128)
  const map = tex(c)
  const m = new T.MeshStandardMaterial({
    map,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: 1.03,
    metalness: 0.15,
    roughness: 0.56,
  })
  m.userData.range = 35
  return m
}
function join(wide: boolean, pendant = -0.87) {
  const w = wide ? 896 : 448
  const edge = new Joinery(w, 224, 128, 128),
    pane = new Joinery(w)
  const front: Tile = [1, 1, 30, 127],
    shadow: Tile = [34, 4, 61, 125],
    metal: Tile = [66, 12, 94, 100],
    light: Tile = [98, 6, 126, 119]
  for (let n = 0; n <= (wide ? 1 : 0); n++) {
    const u = 448 * n
    pane.face(u + 1, 70, -0.006, u + 447, 199, -0.006, [0, 0, 448, 224])
    for (const [x, X] of [
      [u, u + 8],
      [u + 146, u + 155],
      [u + 295, u + 304],
      [u + 441, u + 448],
    ]) {
      edge.face(x, 68, 0.095, X, 200, 0.095, front)
      if (x !== u) edge.face(x, 68, -0.09, x, 200, 0.095, shadow)
      if (X !== u + 448) edge.face(X, 68, 0.095, X, 200, -0.09, shadow)
    }
    edge.face(u, 198, -0.17, u + 448, 198, 0.114, metal, true)
    edge.face(u, 198, 0.114, u + 448, 202, 0.114, front)
    // Dimensional pendant shades hang clear of the back wall. The sightline
    // moves with respect to both the frame and the shelves as the camera turns.
    for (const x of [u + 76, u + 222]) {
      const z = pendant
      edge.face(x - 1, 68, z, x + 1, 87, z, shadow)
      edge.face(x - 11, 85, z + 0.14, x + 11, 91, z + 0.14, metal)
      edge.face(x - 11, 85, z - 0.14, x - 11, 91, z + 0.14, front)
      edge.face(x + 11, 85, z + 0.14, x + 11, 91, z - 0.14, front)
      edge.face(x - 11, 91, z + 0.14, x + 11, 91, z - 0.14, light, true)
      edge.face(x - 10, 91, z + 0.135, x + 10, 93, z + 0.135, light)
    }
  }
  return { frame: edge.finish(), glass: pane.finish() }
}
export const trim = [join(false), join(true)]
// Leave the 14 cm rear flange of a pendant fully in front of the portrait.
export const portraitTrim = [join(false, -0.79), join(true, -0.79)]
