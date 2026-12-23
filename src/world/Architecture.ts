import { rng } from './Map'
import { Joinery, type Tile } from './ShopRooms'
import type { Pen } from './TextureFactory'

// Three palettes: warm rose tuff, cut apricot stone and dark basalt. All
// material swatches and the condenser casing fit on one 256 x 192 sheet.
const stone = ['#985d49', '#b88d73', '#535967']
const high = ['#d49c77', '#dbc3a2', '#8e9094']
const low = ['#503235', '#66504a', '#323646']
const shade = ['#3a242d', '#44353e', '#1b202d']
const fill = (c: Pen, col: string, x: number, y: number, w: number, h: number) => {
  c.fillStyle = col
  c.fillRect(x, y, w, h)
}

export function cutStone(c: Pen) {
  const r = rng(29212)
  for (let i = 0; i < 3; i++) {
    const y = i * 48
    fill(c, stone[i], 0, y, 256, 48)
    const stonework = (top: number, palette: string[]) => {
      const ramp = c.createLinearGradient(0, y + top, 0, y + top + 16)
      palette.forEach((co, j) => ramp.addColorStop(j / (palette.length - 1), co))
      c.fillStyle = ramp
      c.fillRect(0, y + top, 256, 16)
    }
    stonework(0, [high[i], stone[i], stone[i], high[i], stone[i], low[i]])
    stonework(16, [shade[i], low[i], stone[i], low[i]])
    stonework(32, [high[i], high[i], stone[i], high[i], low[i], shade[i]])
    for (let k = 0; k < 48; k += 4)
      for (let j = 0; j < 18; j++) {
        fill(c, r() > 0.5 ? '#ffcf9221' : '#45232a28', r() * 242, y + k, 6 + r() * 8, 0.5 + 2 * r())
      }
    for (let j = 0; j < 1550; j++) {
      fill(c, r() > 0.5 ? '#ffda9c40' : '#240e1946', r() * 256, y + r() * 47, 0.6 + r() * 1.6, 0.6 + r())
    }
  }
  fill(c, '#29202a', 0, 144, 256, 48)
  const casing = c.createLinearGradient(0, 144, 0, 192)
  casing.addColorStop(0, '#e8dcc3')
  casing.addColorStop(0.28, '#c3bbb0')
  casing.addColorStop(1, '#857f78')
  c.fillStyle = casing
  c.fillRect(1, 145, 79, 46)
  c.fillRect(88, 145, 29, 46)
  fill(c, '#655f65', 2, 146, 44, 44)
  const disc = (r: number, col: string) => {
    c.fillStyle = col
    c.beginPath()
    c.arc(24, 168, r, 0, 2 * Math.PI)
    c.fill()
  }
  disc(19, '#292633')
  disc(6, '#716b67')
  for (let i = 0; i < 12; i++) fill(c, '#bcb4a8', 2, 146 + i * 3.8, 44, 1.2)
  fill(c, '#715d57', 49, 145, 1, 46)
  fill(c, '#f4ece2', 50, 150, 28, 8)
  fill(c, '#a65538', 54, 152, 15, 4)
  for (let i = 0; i < 7; i++) fill(c, '#565462', 91, 151 + i * 4, 21, 1.9)
  fill(c, '#453a3d', 122, 145, 33, 46)
  fill(c, '#847069', 155, 145, 51, 46)
  fill(c, '#decab3', 206, 145, 50, 46)
}
// Local windows are defined by the same pixels as the panes baked into
// TextureFactory.front and the reflective glass made by skyWindows.
function jambs(i: number) {
  const a = new Joinery(512, 112, 256, 192),
    count = [5, 4, 6][i],
    w = [55, 71, 57][i],
    v = i * 48
  const face: Tile = [3, v + 1, 253, v + 15],
    back: Tile = [3, v + 16, 253, v + 31],
    cap: Tile = [3, v + 33, 253, v + 47]
  for (let k = 0; k < count; k++) {
    const x = ((k + 0.5) * 512) / count - w * 0.5,
      X = x + w
    // Projecting lintel, shaded soffit, both deep reveals and bevels.
    const top = i === 0 ? 12 : 9
    a.face(x - 7, top, 0.232, X + 7, 17, 0.232, face)
    a.face(x - 7, 17, 0.232, X + 7, 17, 0.002, back, true)
    a.face(x - 5.5, 16, 0.002, x, 93, 0.159, face)
    a.face(x, 16, 0.159, x, 93, 0.002, back)
    a.face(X, 16, 0.002, X, 93, 0.159, back)
    a.face(X, 16, 0.159, X + 5.5, 93, 0.002, face)
    // The upper plane catches the sky; the nosing is shadowed below.
    a.face(x - 7, 92, 0.002, X + 7, 93, 0.305, face, true)
    a.face(x - 7, 93, 0.305, X + 7, 100, 0.305, cap)
  }
  return a.finish()
}
export const surrounds = [0, 1, 2].map(jambs)
export const condenser = (() => {
  const a = new Joinery(84, 58, 256, 192)
  const top: Tile = [210, 147, 250, 190],
    rail: Tile = [160, 147, 203, 190],
    dark: Tile = [126, 148, 148, 188]
  a.face(2, 1, 0.522, 82, 46, 0.522, [1, 145, 80, 190])
  a.face(2, 1, 0, 2, 46, 0.522, [88, 145, 117, 190])
  a.face(82, 1, 0.522, 82, 46, 0, [88, 145, 117, 190])
  a.face(2, 1, 0, 82, 1, 0.522, top, true)
  a.face(2, 46, 0.522, 82, 46, 0, dark, true)
  for (const x of [12, 67]) {
    a.face(x, 46, 0.56, x + 5, 50, 0.56, rail)
    a.face(x, 46, 0, x, 50, 0.56, dark)
    a.face(x + 5, 46, 0.56, x + 5, 50, 0, dark)
    a.face(x, 50, 0.56, x + 5, 50, 0, rail, true)
    a.face(x, 50, 0.185, x + 5, 58, 0.185, dark)
  }
  return a.finish()
})()

// Irregular porous inclusions, rain streaks and worn edges use a separate
// seed so the furniture and the pattern of lit rooms never shuffle.
export function pores(c: Pen, style: number, seed: number) {
  const r = rng(seed + 596241),
    h = c.canvas.height
  for (let j = 0; j < h * 1.4; j++) {
    const x = r() * 512,
      y = r() * h
    const color = r() < 0.5 ? '#efbc8543' : '#1a0e2055'
    for (let k = 0; k < 6; k++) {
      fill(c, color, x + r() * 9, y + r() * 5, 0.6 + r() * 2, 0.5 + r() * 1.3)
    }
  }
  for (let j = 0; j < 88; j++) {
    const x = r() * 512,
      y = r() * h
    const wash = c.createLinearGradient(x, y, x, y + 28)
    wash.addColorStop(0, style === 2 ? '#17182b39' : '#38152035')
    wash.addColorStop(1, '#19061300')
    c.fillStyle = wash
    c.fillRect(x, y, 1 + r() * 9, 29)
  }
}
