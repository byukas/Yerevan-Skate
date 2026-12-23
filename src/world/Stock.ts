import { rng } from './Map'
import { fitting } from './ShopRooms'
import type { Pen } from './TextureFactory'
import type { Interior } from './Storefronts'

// The fascia is no longer a painted strip over the top of the window. Its
// 64 rows become two alpha-cut bands of goods in front of the rear shelves.
// Pixel gutters keep the cutouts well isolated at the first two mip levels.
export function stock(c: Pen, kind: Interior, variant: number) {
  const rand = rng(18035 + 302 * variant + kind.length)
  const pi = Math.PI
  const mode = fitting(kind)
  const brass = '#dcac6a',
    ink = '#1c1420',
    cream = '#ffefce',
    white = '#fff8e4'
  const picks = ['#864338', '#f1d098', '#506858', '#978779', '#bd6754', '#835957', '#e5ab71', '#644036']
  const choose = (src: string[]) => src[Math.floor(rand() * src.length)]
  const block = (col: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = col
    c.fillRect(x, y, w, h)
  }
  function glaze(x: number, y: number, w: number, h: number, upper: string, lower: string) {
    const g = c.createLinearGradient(x, y, x, y + h)
    g.addColorStop(0, upper)
    g.addColorStop(1, lower)
    c.fillStyle = g
    c.fillRect(x, y, w, h)
  }
  function oval(col: string, x: number, y: number, a: number, b = a, rot = 0) {
    c.fillStyle = col
    c.beginPath()
    c.ellipse(x, y, a, b, rot, 0, pi * 2)
    c.fill()
  }
  function stroke(col: string, w: number, ...coords: number[]) {
    c.strokeStyle = col
    c.lineWidth = w
    c.beginPath()
    c.moveTo(coords[0], coords[1])
    for (let i = 2; i < coords.length; i += 2) c.lineTo(coords[i], coords[i + 1])
    c.stroke()
  }
  function halo(x: number, y: number, r: number, col: string) {
    const grad = c.createRadialGradient(x, y, 0, x, y, r)
    grad.addColorStop(0, col)
    grad.addColorStop(1, '#ffca7000')
    c.fillStyle = grad
    c.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  function cup(x: number, y: number, s: number, col = cream) {
    oval('#4d2823a0', x, y, 9 * s, 2 * s)
    oval(col, x, y - 1, 8 * s, 1.4 * s)
    oval(col, x + 5 * s, y - 5 * s, 3 * s, 2.3 * s)
    oval('#6a473b', x + 5 * s, y - 5 * s, 1.75 * s, 1.1 * s)
    oval(col, x, y - 5 * s, 5.1 * s, 4.5 * s)
    block(col, x - 5.5 * s, y - 8 * s, 11 * s, 3 * s)
    oval(white, x, y - 8 * s, 5.5 * s, 1.6 * s)
    oval('#70422a', x, y - 8 * s, 4.5 * s, 1.1 * s)
    stroke('#fff8d7', 0.8 * s, x - 1 * s, y - 8 * s, x + 2 * s, y - 7.5 * s)
    block('#b27d655f', x + 2 * s, y - 6 * s, 1.5 * s, 4 * s)
  }
  function bottle(x: number, y: number, h: number, tone: string) {
    const w = h * 0.36
    block(tone, x - w * 0.2, y - h, w * 0.4, h * 0.37)
    block(brass, x - w * 0.2, y - h, w * 0.4, 1.6)
    oval(tone, x, y - h * 0.56, w * 0.5, w * 0.51)
    block(tone, x - w * 0.5, y - h * 0.56, w, h * 0.56)
    block('#31192265', x + w * 0.15, y - h * 0.57, w * 0.31, h * 0.53)
    block(cream, x - w * 0.45, y - h * 0.46, w * 0.9, h * 0.26)
    block('#fff5c699', x - w * 0.35, y - h * 0.64, 0.8, h * 0.6)
  }
  function fruit(x: number, y: number, r: number, shade: number) {
    const dark = ['#761e1d', '#dc6b1c', '#61702e', '#6d3455', '#b0782b', '#ae4026'][shade],
      light = ['#d2442b', '#efa731', '#97b74e', '#b54c6c', '#efba55', '#dc7951'][shade]
    oval('#2c131785', x + 0.7, y + 1.6, r * 1.2, r)
    oval(dark, x, y, r, r * 0.97)
    oval(light, x - r * 0.11, y - r * 0.24, r * 0.91, r * 0.77)
    oval('#fff9ae9a', x - r * 0.34, y - r * 0.45, r * 0.32, r * 0.19, -0.6)
    if (rand() > 0.78) oval('#577c36', x + r * 0.45, y - r * 0.83, r * 0.53, r * 0.25, -0.64)
  }
  function pastry(x: number, y: number, r: number, k: number) {
    oval('#4b241b8c', x + 0.3, y + 0.6, r * 1.13, r * 0.33)
    if (k === 0 || k === 5) {
      for (let i = -2; i <= 2; i++) {
        const v = y - r * (0.64 - 0.065 * i * i)
        oval('#894120', x + i * r * 0.39, v, r * 0.33, r * (0.69 - 0.12 * Math.abs(i)), i * 0.23)
        oval('#e58e3e', x + i * r * 0.39 - 0.5, v - 0.9, r * 0.285, r * (0.59 - 0.11 * Math.abs(i)), i * 0.23)
        oval('#ffce6c', x + i * r * 0.39 - 1, v - 1.4, r * 0.14, r * 0.3, i * 0.23)
      }
    } else if (k === 1) {
      oval('#9d4f29', x, y - r * 0.64, r, r * 0.77)
      oval('#ed9c4c', x - 0.5, y - r * 0.82, r * 0.96, r * 0.64)
      for (let i = -1; i <= 1; i++) oval('#ffe6a0', x + i * r * 0.47, y - r * 0.92, r * 0.1, r * 0.32, 0.55)
    } else {
      const icing = k === 2 ? '#fff2d0' : k === 3 ? '#80402a' : '#ee9084'
      block('#9b472a', x - r * 0.85, y - r, r * 1.7, r)
      block('#e2a355', x - r * 0.82, y - r * 0.69, r * 1.64, r * 0.4)
      block(icing, x - r * 0.85, y - r * 1.13, r * 1.7, r * 0.42)
      oval(icing, x, y - r * 1.1, r * 0.85, r * 0.36)
      oval(cream, x - r * 0.28, y - r * 1.4, r * 0.32, r * 0.3)
      fruit(x + r * 0.12, y - r * 1.48, r * 0.27, 0)
    }
  }
  function shell(x: number, y: number, r: number) {
    const k = y - r * 0.73
    // Hand-blown cloches: silhouette, turned foot, knob, two narrow highlights.
    c.strokeStyle = '#fff2c4c9'
    c.lineWidth = 1.25
    c.beginPath()
    c.moveTo(x - r, y)
    c.lineTo(x - r, k)
    c.bezierCurveTo(x - r, k - r * 0.9, x + r, k - r * 0.9, x + r, k)
    c.lineTo(x + r, y)
    c.stroke()
    oval('#eeb46f', x, k - r * 0.82, 2, 2.1)
    oval(white, x - 0.5, k - r * 0.86, 1)
    oval('#fff5ccc6', x - r * 0.67, k - r * 0.2, 1.3, r * 0.29, 0.6)
    block('#fff5dda0', x + r * 0.8, k, 1, r * 0.6)
    oval(brass, x, y, r + 1.5, 1.7)
    block(white, x - r, y - 0.7, r * 2, 1)
  }
  function plant(x: number, y: number, h: number, flower: boolean) {
    const pot = h * 0.31
    for (let k = 0; k < 21; k++) {
      const a = (rand() - 0.5) * 1.8
      const u = x + Math.sin(a) * h * 0.39,
        v = y - h * (0.39 + rand() * 0.35 + Math.cos(a) * 0.16)
      stroke('#34513b', 0.8, x, y - pot, u, v)
      oval(choose(['#2b6249', '#66814d', '#afb95f', '#718b4c']), u, v, h * 0.052, h * 0.135, a)
      if (flower && k % 3 === 1) {
        const co = choose(['#c7354c', '#f77d6e', '#eeab84', '#fff2c6'])
        for (let p = 0; p < 5; p++) oval(co, u + Math.cos(p * 1.26) * 2, v + Math.sin(p * 1.26) * 2, 2.15)
        oval('#fcdc65', u, v, 1.2)
      }
    }
    glaze(x - pot * 0.43, y - pot, pot * 0.86, pot, '#d19c6b', '#713934')
    block('#ffe4b6', x - pot * 0.5, y - pot, pot, 1.8)
  }
  // Dense rack of pantry stock at the back, leaving the espresso machine,
  // menus and actual category visible. Distinct seeds do not affect gameplay.
  const food = kind === 'bakery' || kind === 'patisserie'
  if (food || kind === 'coffee' || mode === 'stand' || kind === 'drinks') {
    for (let n = 0; n < 3; n++) {
      if (kind === 'coffee' && (n === 1 || n === variant * 2)) continue
      if (kind === 'grocery' && n === 1) continue
      const a = 149 * n + 8
      for (let j = 0; j < 4; j++) {
        const y = 100 + 24 * j
        glaze(a, y - 23, 133, 23, '#9b6034', '#452525')
        if (mode === 'stand' && kind === 'produce') {
          for (let k = 0; k < 3; k++) {
            const col = (k + 2 * j + n * 2) % 6
            for (let l = 2; l >= 0; l--)
              for (let i = 0; i < 6; i++)
                fruit(a + 3 + k * 44 + i * 6.9 + (l % 2 ? 2 : 0), y - 4 - 5 * l + rand() * 1.5, 3.9, col)
          }
        } else if (food) {
          for (let k = 0; k < 9; k++)
            pastry(a + 9 + k * 14.3, y - 3, 6.6, kind === 'bakery' ? (k + j) % 2 : (k + j + n) % 6)
        } else {
          for (let k = 0; k < 14; k++) {
            const x = a + 4.5 + k * 9.45,
              h = 13 + rand() * 6
            if (kind === 'drinks' || (j + k + n) % 5 === 0)
              bottle(x, y - 1, h, choose(['#4e693c', '#322127', '#993b26', '#bd8833']))
            else {
              const color = choose(picks)
              block(color, x - 4, y - h, 8, h)
              block(cream, x - 4, y - h + 2, 7.5, 1)
              block('#ffedbbcc', x - 3, y - h * 0.67, 6, 4)
              block('#3a191875', x + 1.8, y - h + 1, 2, h - 2)
            }
          }
        }
        block('#402729', a, y, 133, 4)
        block('#f1a344', a, y, 133, 1.2)
        block(cream, a + 2, y + 2, 129, 1)
        for (let i = 0; i < 3; i++) block('#fff1c9', a + 12 + i * 45, y, 9, 2.8)
      }
    }
  }
  if (kind === 'restaurant') {
    // Upholstered banquettes and locally coloured landscapes behind the
    // tables. Keep the luminance below the threshold of the night bloom.
    glaze(0, 67, 448, 132, '#291d24', '#954733')
    for (let i = 0; i < 3; i++) {
      const x = i * 149
      glaze(x + 2, 73, 145, 96, '#523336', '#94613f')
      for (let v = 0; v < 144; v += 6) block('#38201c2e', x + 4 + v, 73, 1.5, 83)
      if (i === 1) {
        block('#301922', x + 13, 87, 123, 67)
        for (let j = 0; j < 3; j++) {
          const y = 109 + j * 20
          for (let k = 0; k < 11; k++)
            bottle(
              x + 22 + k * 10.5,
              y - 2,
              14 + rand() * 5,
              choose(['#734336', '#99723b', '#415649', '#84394a']),
            )
          block('#c28c56', x + 14, y - 1, 121, 2)
          block('#f0bd78', x + 14, y + 1, 121, 1)
        }
      } else {
        block('#29191d', x + 29, 87, 95, 58)
        block('#9f7548', x + 31, 89, 91, 54)
        glaze(x + 34, 92, 85, 48, '#466566', '#cea572')
        oval('#efb462', x + (i ? 59 : 92), 108, 6)
        for (let j = 0; j < 85; j++) {
          const y = 112 + Math.abs(j - (i ? 51 : 32)) * 0.51 + rand() * 1.4
          block('#533846', x + 34 + j, y, 1, 140 - y)
          if (y < 120) block('#d0b499', x + 34 + j, y, 1, (120 - y) * 0.63 + rand() * 2)
          block('#2c3339', x + 34 + j, 132 + 3 * Math.sin(j * 0.15), 1, 7)
        }
        for (const u of [15, 135]) {
          block('#40222b', x + u - 1, 97, 2, 30)
          halo(x + u, 109, 21, '#f3ab5082')
          glaze(x + u - 4, 105, 8, 9, '#fbdc9c', '#cf7b35')
          block(cream, x + u - 3, 111, 6, 2)
        }
      }
      glaze(x + 4, 151, 143, 42, '#883c31', '#3e202b')
      for (let j = 0; j < 8; j++) {
        const a = x + 6 + j * 17.5
        block('#4614268a', a, 153, 1.9, 30)
        block('#ea775235', a + 3, 153, 1.5, 27)
        oval('#592526', a + 8, 165, 1.4)
      }
      block('#4e1b23', x + 3, 181, 143, 4)
      glaze(x + 4, 185, 143, 9, '#a04b3d', '#431d2d')
      if (!i) plant(18, 185, 66, false)
      if (i === 2) plant(426, 187, 54, false)
    }
  }
  for (const x of [2, 151, 300, 443]) {
    block('#2f2024', x - 1, 67, 5, 132)
    block('#f4cc918d', x + 2, 68, 1, 130)
  }
  glaze(0, 67, 448, 25, '#1e1222d0', '#30182200')
  glaze(0, 173, 448, 26, '#80372a00', '#191524d6')
  for (const x of [75, 219, 365]) halo(x, 97, 69, '#ffda812e')
  // Front pedestal: ribbed walnut, warm rim, shaded toe kick.
  glaze(0, 199, 448, 25, '#e2ad67', '#301b24')
  for (let i = 0; i < 86; i++) {
    const x = i * 5.24
    block('#32101a66', x, 204, 2.9, 17)
    block('#f9df9936', x + 2.8, 204, 1, 17)
  }
  block('#ffe6ad', 0, 199, 448, 1.7)
  block('#4e2422', 0, 202, 448, 2)
  block('#271621', 0, 221, 448, 3)
  glaze(150, 204, 144, 18, '#774235', '#341823')
  for (const x of [160, 201, 242]) {
    block('#2513228a', x, 207, 36, 12)
    block('#854735', x + 2, 208, 33, 10)
    block('#cd915b', x + 1, 217, 34, 1)
  }
  for (let j = 0; j < 3; j++)
    for (let k = 0; k < 10; k++)
      block((j + k) % 2 ? '#63403b' : '#563a38', 297 + k * 15, 204 + j * 6.1, 14.5, 5.7)
  c.clearRect(0, 0, 448, 64)
  block('#33212a', 149, 205, 5, 17)
  if (mode === 'case') {
    block('#d8b37a', 390, 3, 55, 1.9)
    block('#fff1c5', 390, 3, 55, 0.8)
    for (const x of [390, 444]) {
      block('#906145', x, 4, 1.05, 57)
      block('#fbdcaa', x, 5, 0.52, 54)
    }
    for (const x of [396, 408, 424]) stroke('#f7f6e19a', 0.6, x, 7, x - 3, 21)
  }
  c.save()
  c.beginPath()
  c.rect(2, 1, 382, 61)
  c.clip()
  if (mode === 'case' || mode === 'stand' || mode === 'shelves') {
    for (let row = 0; row < 2; row++) {
      const y = 28 + 31 * row
      c.save()
      c.beginPath()
      c.rect(4, y - 26, 379, 28)
      c.clip()
      if (mode === 'stand') {
        for (let k = 0; k < 6; k++) {
          const x = 5 + k * 63,
            col = (row * 3 + k) % 6
          for (let l = 2; l >= 0; l--)
            for (let i = 0; i < 7; i++)
              fruit(x + 5.6 + 8.3 * i + (l % 2) * 3, y - 8 - 6 * l + rand() * 2, 5.2 + rand() * 0.7, col)
          glaze(x, y - 5, 62, 6, '#dd9251', '#743622')
          for (let i = 0; i < 2; i++) block('#41281d', x + 3 + 56 * i, y - 9, 2, 10)
          block('#fff4cb', x + 23, y - 7, 16, 6)
          for (let i = 0; i < 4; i++) block('#704d37', x + 25 + i * 3, y - 5, 1, 3)
        }
      } else if (mode === 'case') {
        for (let i = 0; i < 10; i++) {
          const x = 24 + i * 37.85
          oval('#955634', x, y - 1, 18, 1.6)
          oval(white, x, y - 2, 17.5, 1.1)
          if (kind === 'gelato') {
            for (let j = 0; j < 4; j++)
              oval(['#ffb2a5', '#ffecb2', '#a3c983', '#98634d'][(i + row) % 4], x - 12 + j * 8, y - 7, 5, 6)
            glaze(x - 17, y - 7, 34, 7, '#e2dbcf', '#625965')
          } else if (kind === 'coffee' && ((i + variant) % 3 === 0 || (row && i % 2 === 1))) {
            cup(x - 8, y - 4, 1.04)
            cup(x + 8, y - 4, 1.04, i % 2 ? '#bd5940' : cream)
          } else if (kind === 'counter') {
            for (const d of [-8, 8]) {
              block('#bd3e29', x + d - 7, y - 14, 14, 12)
              for (let k = 0; k < 4; k++) block('#f4bf4f', x + d - 6 + k * 3, y - 17 - rand() * 5, 2, 8)
              block(cream, x + d - 7, y - 14, 14, 2)
            }
          } else {
            const k = kind === 'bakery' ? (i * 3 + row + Math.floor(i / 3)) % 2 : (i + row + 2) % 6
            pastry(x - 7.6, y - 3, 6.2, k)
            pastry(x + 7.6, y - 3, 6.2, k)
            if (!row && i % 2 === 1) shell(x, y - 3, 15.3)
          }
        }
      } else if (kind === 'shoes') {
        for (let i = 0; i < 9; i++) {
          const x = 10 + i * 42,
            col = choose(picks)
          block(col, x, y - 18, 11, 16)
          oval(col, x + 17, y - 7, 18, 6, 0.18)
          block(white, x, y - 5, 36, 5)
          for (let k = 0; k < 4; k++)
            stroke(brass, 1, x + 9 + k * 3, y - 13 + k * 0.7, x + 7 + k * 3, y - 10 + k * 0.7)
        }
      } else if (kind === 'tech') {
        for (let i = 0; i < 12; i++) {
          const x = 13 + i * 31
          block(ink, x, y - 22, 15, 22)
          glaze(x + 1, y - 21, 13, 18, i % 3 ? '#81cef6' : '#f49f79', '#282957')
        }
      } else {
        for (let i = 0; i < 32; i++) {
          const x = 11 + i * 11.8,
            h = 15 + rand() * 9
          if (kind === 'drinks' || kind === 'cosmetics') bottle(x, y, h, choose(picks))
          else {
            block(kind === 'pharmacy' ? cream : choose(picks), x - 5, y - h, 10.4, h)
            for (let k = 0; k < 2; k++)
              block(kind === 'pharmacy' ? '#57aa8a' : brass, x - 5, y - h + 3 + k * 4, 10, 1.5)
            block('#341e3570', x + 3, y - h, 2, h)
          }
        }
      }
      c.restore()
    }
  } else if (mode === 'rack') {
    const palette = variant
      ? ['#99563d', '#2c3540', '#a69f89', '#dbad6e', '#3e5860']
      : ['#193c49', '#994735', '#c2a377', '#e5d2b7', '#745360']
    for (let i = 0; i < 10; i++) {
      const x = 24 + i * 37.3,
        end = i % 3 ? 37 : 56,
        col = choose(palette)
      stroke('#3b2325', 1.25, x, 1, x, 6, x - 15, 11, x + 15, 11, x, 6)
      c.fillStyle = col
      c.beginPath()
      c.moveTo(x - 6, 8)
      c.lineTo(x - 16, 12)
      c.lineTo(x - 20, 36)
      c.lineTo(x - 14, 37)
      c.lineTo(x - 11, 25)
      c.lineTo(x - 13, end)
      c.lineTo(x + 13, end)
      c.lineTo(x + 11, 25)
      c.lineTo(x + 14, 37)
      c.lineTo(x + 20, 36)
      c.lineTo(x + 16, 12)
      c.lineTo(x + 6, 8)
      c.closePath()
      c.fill()
      for (let k = 0; k < 5; k++) block(k % 2 ? '#1c0b2133' : '#fff8d022', x - 11 + k * 4, 14, 2, end - 15)
      stroke(cream, 1.2, x - 6, 8, x, 13, x + 6, 8)
      stroke('#362333aa', 1, x, 13, x, end - 1)
      for (let k = 0; k < 4; k++) oval(brass, x + 1, 18 + 5 * k, 0.67)
      if (i % 3) {
        for (let f = 0; f < 4; f++) {
          block(choose(palette), x - 16, 46 + 3.3 * f, 32, 3.2)
          block('#ffefd275', x - 15, 46 + 3.3 * f, 29, 0.65)
        }
      }
    }
  } else if (kind === 'restaurant') {
    for (const x of [67, 188, 308]) {
      for (const u of [-25, 25]) {
        oval('#d0a074', x + u, 58, 13, 2.2)
        oval('#fbdbab', x + u, 57, 11, 1.5)
        block('#d9ccaf', x + u + 2, 46, 1, 10)
        oval('#e6dcb5', x + u + 2.5, 44, 3.6, 5)
        oval('#8b3231', x + u + 2.5, 46, 2.7, 2)
      }
      bottle(x - 12, 58, 23, '#46624d')
      if (x === 188) plant(x + 6, 58, 26, true)
      else {
        block('#d89855', x + 3, 46, 5, 13)
        oval('#fff0aa', x + 5.5, 44, 1.8, 3.4)
        halo(x + 5.5, 43, 12, '#ffbd6997')
      }
    }
  } else if (kind === 'flowers') {
    for (let j = 0; j < 12; j++) plant(22 + 31 * j, 60, 39 + rand() * 23, true)
  } else {
    for (const x of [30, 303]) plant(x, 60, 53 + rand() * 9, false)
    if (kind === 'salon' || kind === 'reception') {
      glaze(77, 33, 164, 28, '#956349', '#37232b')
      block(cream, 73, 32, 172, 2.5)
      if (kind === 'reception') {
        block('#2b2e39', 136, 12, 48, 18)
        block('#282632', 157, 27, 5, 5)
      } else for (let k = 0; k < 8; k++) bottle(95 + k * 18, 32, 16 + rand() * 5, choose(picks))
    }
  }
  c.restore()
}
