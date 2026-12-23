import * as T from 'three'
import { rng } from './Map'
import type { Pen } from './TextureFactory'

// All of these skins are painted once on small, shared sheets. Their details never
// add lights or per-frame drawables, and use their own RNG, independent of gameplay.
const tau = Math.PI * 2
const tile = (c: Pen, col: string, x: number, y: number, w: number, h: number) => {
  c.fillStyle = col
  c.fillRect(x, y, w, h)
}

function speckle(c: Pen, seed: number, level: number) {
  const r = rng(seed)
  const p = c.getImageData(0, 0, c.canvas.width, c.canvas.height)
  for (let i = 0; i < p.data.length; i += 4) {
    const f = level * (r() + r() - 1)
    p.data[i] += f
    p.data[i + 1] += f
    p.data[i + 2] += f
  }
  c.putImageData(p, 0, 0)
}

// A 20 m DEM square: staggered courses, low-contrast bevels, little inclusions
// and a few oxidised slabs. No high-contrast one-pixel seams to strobe while riding.
export function paving(c: Pen) {
  const rand = rng(4113)
  tile(c, '#43424c', 0, 0, 512, 512)
  const shades = ['#5e5c62', '#605d62', '#595b63', '#626167', '#59575d', '#5a5b61', '#615b60']
  for (let row = 0; row < 16; row++) {
    const y = row * 32
    for (let j = 0; j < 8; j++) {
      const x = j * 64 + (row % 2) * 32
      const col = shades[Math.floor(rand() * shades.length)]
      const draw = (u: number) => {
        tile(c, col, u + 0.9, y + 0.9, 63.1, 31.1)
        tile(c, '#f8dabc35', u + 1, y + 1, 62, 0.86)
        tile(c, '#ffebd327', u + 1, y + 1, 0.9, 30)
        tile(c, '#19152530', u + 1, y + 31, 62, 0.95)
        tile(c, '#100e1e18', u + 63, y, 1, 31)
      }
      draw(x)
      if (x > 448) draw(x - 512)
    }
  }
  for (let i = 0; i < 1900; i++) {
    const x = rand() * 512,
      y = rand() * 512
    tile(c, rand() > 0.53 ? '#fbe7c51c' : '#10092245', x, y, 0.6 + 1.4 * rand(), 0.6 + rand())
  }
  speckle(c, 382, 10)
}

// Marks left by tyres run along the length of the actual road ribbon. Paint
// both colour and roughness so the same patches still read after a day switch.
export function wear(c: Pen, rough: Pen) {
  const r = rng(6744)
  for (const x of [0, 93, 181, 331, 419, 512]) {
    const side = x === 0 || x === 512
    const fade = c.createLinearGradient(x - 46, 0, x + 46, 0)
    fade.addColorStop(0, '#00000000')
    fade.addColorStop(0.5, side ? '#070c19b0' : '#04071354')
    fade.addColorStop(1, '#00000000')
    c.fillStyle = fade
    c.fillRect(x - 46, 0, 92, 512)
    for (let i = 0; i < 60; i++) {
      const u = x + (r() - 0.5) * 42,
        v = r() * 512
      tile(c, r() < 0.7 ? '#847d7834' : '#18142147', u, v, 0.35 + r(), side ? 0.8 + r() * 2 : 6 + r() * 49)
      tile(rough, '#16161632', u, v, 0.8 + r() * 2, 11 + r() * 44)
    }
  }
  for (let j = 0; j < 12; j++) {
    let x = r() * 512,
      y = r() * 512
    c.beginPath()
    c.moveTo(x, y)
    for (let i = 0; i < 11; i++) {
      x += r() * 7 - 3.5
      y += r() * 5
      c.lineTo(x, y)
    }
    c.strokeStyle = '#06081894'
    c.lineWidth = 1.2
    c.stroke()
  }
}

// Lacy cast iron surrounding a tree well, with weathered bronze glints. The
// ground is still visible between the castings beyond the edge of the circle.
export function grate(c: Pen) {
  c.translate(64, 64)
  for (const [rad, colour] of [
    [62, '#282432'],
    [59, '#837263'],
    [57, '#242532'],
    [19, '#453229'],
  ] as const) {
    c.beginPath()
    c.arc(0, 0, rad, 0, tau)
    c.fillStyle = colour
    c.fill()
  }
  for (let i = 0; i < 40; i++) {
    c.rotate(tau / 40)
    tile(c, '#75695d', -1, 19, 2, 37)
    tile(c, '#aaa398', -1, 19, 0.5, 36)
  }
  for (const rad of [21, 36, 50]) {
    c.strokeStyle = '#786e65'
    c.lineWidth = 2.4
    c.beginPath()
    c.arc(0, 0, rad, 0, tau)
    c.stroke()
  }
  const rand = rng(238)
  for (let i = 0; i < 13; i++) {
    c.rotate(rand() * tau)
    c.fillStyle = i % 2 ? '#91623a' : '#ac914f'
    c.beginPath()
    c.ellipse(0, 24 + rand() * 38, 1.5, 3.4, rand() * tau, 0, tau)
    c.fill()
  }
}

export function bark(c: Pen) {
  const r = rng(91841)
  const g = c.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, '#39282a')
  g.addColorStop(0.42, '#735040')
  g.addColorStop(0.82, '#594036')
  g.addColorStop(1, '#30272a')
  c.fillStyle = g
  c.fillRect(0, 0, 128, 256)
  for (let i = 0; i < 440; i++) {
    const x = r() * 128,
      y = r() * 268 - 15
    c.strokeStyle = r() < 0.52 ? '#1b122660' : '#f1bb853d'
    c.lineWidth = 0.62 + 2 * r()
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(x + 4 * r() - 2, y + 12 * r())
    c.lineTo(x + 5 * r() - 2, y + 7 + 27 * r())
    c.stroke()
  }
  speckle(c, 193, 16)
}

// Two different plane-tree silhouettes built from branching boughs, individual
// leaf clusters and translucent gaps. The shrub uses a denser lower silhouette.
export function foliage(c: Pen, variant: number) {
  const shrub = variant === 2,
    random = rng(93834 + 4593 * variant)
  const palette = [
    ['#132728', '#19332a', '#27412f', '#415835', '#637044', '#879256', '#b4ab64'],
    ['#1e2825', '#2c3926', '#434524', '#5a592b', '#867037', '#aa8944', '#d7ac64'],
    ['#132d2c', '#193c33', '#194637', '#255644', '#396c4b', '#598153', '#839261'],
  ][variant]
  const branch = (x: number, y: number, u: number, v: number, width: number) => {
    c.strokeStyle = '#38262a'
    c.lineCap = 'round'
    c.lineWidth = width
    c.beginPath()
    c.moveTo(x, y)
    c.quadraticCurveTo(x + (u - x) * 0.57, y + (v - y) * 0.32, u, v)
    c.stroke()
    c.strokeStyle = '#8855389a'
    c.lineWidth = width * 0.23
    c.stroke()
  }
  const knots: Array<[number, number, number]> = []
  for (let i = 0; i < 17; i++) {
    const angle = ((i + 0.5) * tau) / 17
    const rad = (0.74 + 0.25 * random()) * (i % 4 === 0 ? 0.41 : 1)
    const x = 192 + Math.cos(angle) * rad * (variant === 1 ? 117 : 137)
    const y = shrub
      ? 197 + Math.sin(angle) * rad * 127
      : 171 + Math.sin(angle) * rad * 118 + (variant ? 12 : 0)
    const bx = 188 + (x - 188) * 0.6,
      by = 296 + (y - 296) * 0.61
    if (!shrub) {
      branch(192, 377 - random() * 60, bx, by, 3 + random() * 6)
      branch(bx, by, x, y, 1.8 + random() * 3)
    }
    knots.push([x, y, random() * 1.7])
  }
  knots.push([195, 141, 1], [187, 207, 0.5], [205, 98, 1.2], [204, 266, 0.3])
  for (const [x, y, highlight] of knots) {
    for (let k = 0; k < 7; k++) {
      const u = x + (random() - 0.5) * 62,
        v = y + (random() - 0.5) * 67,
        spread = 22 + random() * 15
      const value = 0.72 + highlight * 1.18 + (200 - v) / 104 + random() * 1.55
      for (let i = 0; i < 34; i++) {
        const a = random() * tau,
          d = spread * Math.sqrt(random())
        const px = u + Math.cos(a) * d,
          py = v + Math.sin(a) * d * 0.73
        const shade = Math.max(0, Math.min(6, Math.floor(value + (v - py) * 0.079 + random() * 1.45)))
        c.fillStyle = palette[shade]
        c.beginPath()
        c.ellipse(px, py, 2.2 + 3 * random(), 4.2 + 5 * random(), a + random() * 1.28, 0, tau)
        c.fill()
      }
    }
  }
  // Hold thin, visible twigs below the foliage but not a dark rectangular base.
  if (!shrub) {
    branch(192, 382, 191, 311, 11)
    branch(191, 343, 149, 279, 5)
    branch(191, 342, 233, 254, 6)
  }
}

// The CPU rasterizer culls back faces. Build each axis of the crown with its
// own reversed side. A single instance replaces four double-sided quads and
// does not resubmit every leaf through both sides of the WebGL shadow pass.
export function crossedCards() {
  const position: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  for (let j = 0; j < 4; j++) {
    const a = (Math.PI * j) / 2,
      x = Math.cos(a) * 0.5,
      z = -Math.sin(a) * 0.5,
      i = j * 4
    position.push(-x, -0.5, -z, x, -0.5, z, x, 0.5, z, -x, 0.5, -z)
    uv.push(0, 0, 1, 0, 1, 1, 0, 1)
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

export function tuff(c: Pen, kind: 'column' | 'planter' | 'curb') {
  const r = rng(5326)
  const { width: w, height: h } = c.canvas
  const shades =
    kind === 'column'
      ? ['#b2836a', '#ba8b70', '#bc8b6e', '#a77662']
      : kind === 'planter'
        ? ['#98624f', '#885947', '#7d5049', '#9d6756']
        : ['#817d7d', '#7c797a', '#847f83', '#7f7979']
  const n = kind === 'column' ? 1 : kind === 'curb' ? 9 : 4,
    m = kind === 'column' ? 13 : kind === 'curb' ? 1 : 3
  tile(c, '#513c3c', 0, 0, w, h)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const x = (w * i) / n,
        y = (h * j) / m
      tile(c, shades[Math.floor(r() * 4)], x + 0.6, y + 0.8, w / n - 0.6, h / m - 0.8)
      tile(c, '#ffe6be5c', x + 1, y + 1, w / n - 1, 1)
    }
  for (let i = 0; i < 800; i++) tile(c, r() < 0.7 ? '#39243549' : '#ffeecc59', r() * w, r() * h, 1 + r(), 1)
  const grad = c.createLinearGradient(0, 0, kind === 'column' ? w : 0, kind === 'column' ? 0 : h)
  grad.addColorStop(0, '#fdd9a94a')
  grad.addColorStop(0.19, '#eeaa8809')
  grad.addColorStop(0.78, '#23193116')
  grad.addColorStop(1, '#130b255f')
  c.fillStyle = grad
  c.fillRect(0, 0, w, h)
  if (kind !== 'curb') {
    const cap = kind === 'planter' ? 7 : 16
    for (const y of [0, h - cap]) {
      tile(c, '#684440', 0, y, w, cap)
      tile(c, '#be8c6e', 0, y + 1, w, cap * 0.68)
      tile(c, '#d5ae86', 0, y + 1, w, 1.5)
    }
  }
  speckle(c, 45, 12)
}

export function garden(c: Pen, water: boolean) {
  const rand = rng(6192)
  const gradient = c.createLinearGradient(0, 0, 0, 256)
  gradient.addColorStop(0, water ? '#285064' : '#293c32')
  gradient.addColorStop(0.53, water ? '#429695' : '#536940')
  gradient.addColorStop(1, water ? '#1d5969' : '#25382a')
  c.fillStyle = gradient
  c.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 2500; i++) {
    const u = rand() * 256,
      v = rand() * 256
    tile(
      c,
      rand() < 0.5 ? (water ? '#d9ffff5c' : '#add7834a') : water ? '#141e373e' : '#0c221e63',
      u,
      v,
      water ? 15 * rand() : 2,
      water ? 0.9 : 2.3,
    )
  }
  for (let i = 0; i < 4; i++) {
    tile(c, water ? '#e3d4b7' : '#33422b', 0, 0, 256, 4)
    if (!water) {
      for (let j = 0; j < 125; j++) {
        const x = rand() * 256,
          y = 3 + rand() * 10
        tile(c, ['#c36037', '#e7974a', '#a44639', '#b66d45', '#597642'][j % 5], x, y, 2.7, 2.4)
      }
    }
    c.translate(256, 0)
    c.rotate(Math.PI / 2)
  }
}
