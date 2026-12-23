import { rng } from './Map'
import type { Pen } from './TextureFactory'
import type { Interior } from './Storefronts'

// Shared rear-wall art for each trade. Anonymous windows keep this single
// opaque strip while signed bays also get the cutouts and fittings in Stock.
export function paintWindow(c: Pen, kind: Interior, variant = 0) {
  const rand = rng(23975 + variant * 551)
  const pi = Math.PI
  const wood = '#632f29',
    bronze = '#c28149',
    milk = '#ffefd1',
    metal = '#262330'
  function box(co: string, x: number, y: number, w: number, h: number) {
    c.fillStyle = co
    c.fillRect(x, y, w, h)
  }
  function fade(top: string, bottom: string, x: number, y: number, w: number, h: number) {
    const g = c.createLinearGradient(x, y, x, y + h)
    g.addColorStop(0, top)
    g.addColorStop(1, bottom)
    c.fillStyle = g
    c.fillRect(x, y, w, h)
  }
  function oval(co: string, x: number, y: number, rx: number, ry = rx, angle = 0) {
    c.fillStyle = co
    c.beginPath()
    c.ellipse(x, y, rx, ry, angle, 0, pi * 2)
    c.fill()
  }
  function line(co: string, width: number, ...q: number[]) {
    c.strokeStyle = co
    c.lineWidth = width
    c.beginPath()
    c.moveTo(q[0], q[1])
    for (let k = 2; k < q.length; k += 2) c.lineTo(q[k], q[k + 1])
    c.stroke()
  }
  function shape(co: string, ...q: number[]) {
    c.fillStyle = co
    c.beginPath()
    c.moveTo(q[0], q[1])
    for (let k = 2; k < q.length; k += 2) c.lineTo(q[k], q[k + 1])
    c.closePath()
    c.fill()
  }
  function pool(x: number, y: number, r: number, co: string) {
    const g = c.createRadialGradient(x, y, 1, x, y, r)
    g.addColorStop(0, co)
    g.addColorStop(1, '#ffcb7a00')
    c.fillStyle = g
    c.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  function board(x: number, y: number, w: number) {
    box('#160f22a0', x, y, w, 8)
    box('#864328', x, y - 1, w, 6)
    box('#ffe1a2', x, y, w, 2)
  }
  function plant(x: number, y: number, s = 1, bloom = false) {
    for (let k = -4; k <= 4; k++) {
      const dx = x + k * 4 * s,
        dy = y - (34 - rand() * 9 - Math.abs(k) * 1.9) * s
      line('#476242', 1.7 * s, x, y, dx, dy)
      oval(k % 2 ? '#849e56' : '#41623c', dx, dy, 4 * s, 13 * s, k * 0.22)
      if (bloom) {
        const flower = ['#f99c8f', '#fff1db', '#ffca5b', '#be3562'][(k + Math.floor(x)) % 4]
        for (let a = 0; a < 6; a++)
          oval(
            flower,
            dx + Math.cos(a * 1.047) * 5 * s,
            dy - 10 * s + Math.sin(a * 1.047) * 5 * s,
            4.6 * s,
            4.4 * s,
          )
        oval('#e98932', dx, dy - 10 * s, 3 * s)
      }
    }
    shape('#944431', x - 13 * s, y - 15 * s, x + 13 * s, y - 15 * s, x + 10 * s, y, x - 10 * s, y)
    fade('#ffd7a5', '#ad6041', x - 13 * s, y - 16 * s, 26 * s, 5 * s)
  }
  function tiling(x: number, tone: string) {
    for (let j = 0; j < 8; j++) for (let i = 0; i < 7; i++) box(tone, x + 4 + i * 20, 78 + j * 12, 19, 11)
  }
  function counter(x: number, y: number, tone = '#7d4533') {
    fade(tone, '#342026', x + 1, y, 148, 203 - y)
    for (let k = 0; k < 21; k++) box('#140d174f', x + 3 + k * 7, y, 2, 202 - y)
    fade('#f0b46765', '#2f142300', x + 2, y + 4, 147, 15)
    board(x + 1, y, 148)
  }
  function mug(x: number, y: number, s = 1, col = milk) {
    oval('#2a101870', x, y + 1, 19 * s, 3 * s)
    oval(col, x, y, 18 * s, 2 * s)
    oval(col, x + 12 * s, y - 10 * s, 7 * s, 6 * s)
    oval('#713a2b', x + 12 * s, y - 10 * s, 4 * s, 4 * s)
    oval(col, x, y - 10 * s, 11 * s, 10 * s)
    box(col, x - 11 * s, y - 16 * s, 22 * s, 7 * s)
    oval(col, x, y - 16 * s, 11 * s, 3.4 * s)
    oval('#733120', x, y - 16 * s, 9 * s, 2.5 * s)
    line('#f5ba78', s, x - 6 * s, y - 16 * s, x + 2 * s, y - 15 * s, x + 6 * s, y - 16 * s)
    box('#d6996c65', x - 8 * s, y - 13 * s, 3 * s, 7 * s)
  }
  function espresso(x: number) {
    tiling(x, '#f5d8ac38')
    // Polished two-group machine, steam wand, stacked ceramics and a grinder.
    counter(x, 164)
    fade('#383038', '#161521', x + 15, 112, 89, 50)
    fade('#fff1c5', '#ab7659', x + 16, 112, 88, 15)
    box('#eff2da', x + 20, 111, 79, 3)
    for (let k = 0; k < 4; k++) mug(x + 27 + k * 21, 111, 0.55)
    for (const dx of [38, 76]) {
      box('#7f352d', x + dx - 13, 116, 26, 8)
      for (let i = 0; i < 3; i++) oval('#f4e3b5', x + dx - 7 + i * 7, 120, 1.7)
      fade('#e2b083', '#755644', x + dx - 9, 127, 18, 7)
      line('#ffedc3', 2, x + dx, 132, x + dx, 140)
      line('#221720', 4, x + dx + 5, 131, x + dx + 21, 133)
      mug(x + dx, 157, 0.8)
    }
    for (const dx of [17, 98]) fade('#f3cf95', '#765e51', x + dx, 125, 5, 34)
    box('#e6cfab', x + 15, 157, 91, 4)
    shape('#603327', x + 113, 104, x + 138, 104, x + 131, 128, x + 119, 128)
    box('#221a21', x + 112, 102, 27, 5)
    box('#d9bb91', x + 120, 126, 13, 29)
    box('#231c21', x + 116, 154, 23, 7)
    mug(x + 119, 165, 1.12)
    oval('#633628', x + 62, 185, 24, 12)
    oval('#ffd487', x + 62, 185, 10, 6, -0.72)
    line('#73301b', 2, x + 56, 191, x + 60, 184, x + 69, 180)
  }
  function chalk(x: number) {
    fade('#d3a775', '#b96b47', x + 12, 86, 126, 67)
    fade('#26403a', '#15221e', x + 15, 89, 120, 61)
    mug(x + 48, 133, 0.7)
    for (let i = -1; i <= 1; i++) {
      const a = x + 48 + i * 5
      line('#e6cea0', 1, a, 115, a - 1.5, 111, a, 107, a - 1, 105)
    }
    for (let j = 0; j < 5; j++) {
      box('#ffd998', x + 75, 103 + j * 8, 36 - (j % 2) * 8, 1.8)
      box('#d9955b', x + 120, 103 + j * 8, 6, 2)
    }
    counter(x, 172, '#34504a')
    plant(x + 27, 171, 0.83)
    mug(x + 73, 172, 0.96)
    mug(x + 111, 171, 0.8, '#ffb270')
    stool(x + 80, 199)
  }
  function stool(x: number, y: number) {
    for (const d of [-1, 1]) line('#2a1d27', 3, x + d * 7, y - 20, x + d * 11, y + 2)
    oval('#51272a', x, y - 21, 17, 5)
    oval('#c17c48', x, y - 23, 17, 3)
  }
  function sweets(x: number, loaves = false) {
    counter(x, 176)
    const frame = loaves ? '#7d4425' : '#513035'
    fade(frame, '#e2a56f', x + 7, 109, 135, 66)
    for (let j = 0; j < 2; j++) {
      const y = 139 + 31 * j
      for (let k = 0; k < 4; k++) {
        const a = x + 24 + k * 33
        if (loaves) {
          oval('#8c441f', a, y - 9, 15, 11, -0.13)
          oval('#edac54', a, y - 12, 14, 9, -0.13)
          for (const d of [-6, 0, 6]) oval('#fff0a9', a + d, y - 15, 1.6, 5, 0.45)
        } else {
          const top = ['#f49c83', milk, '#d4864a', '#f4ce77'][(j + k) % 4]
          box('#682e2f', a - 12, y - 16, 25, 15)
          box(top, a - 12, y - 17, 25, 5)
          box(milk, a - 12, y - 8, 25, 2.5)
          oval('#bf292f', a, y - 20, 4)
          oval('#ffc7ab', a - 1, y - 21, 1.4)
        }
      }
      board(x + 7, y, 135)
    }
    box('#ffe5a4', x + 5, 106, 139, 3)
    for (const a of [6, 139]) box('#ecc99d', x + a, 109, 3, 65)
    shape('#e6f4fc28', x + 82, 110, x + 115, 110, x + 80, 174, x + 47, 174)
    if (kind === 'coffee') {
      mug(x + 43, 106, 0.77)
      mug(x + 83, 106, 0.85)
    }
  }
  const fruits = [
    ['#ce2e24', '#ff9367', '#6f1917'],
    ['#eb8b12', '#ffda75', '#b45119'],
    ['#9eb83e', '#e6f991', '#536d26'],
    ['#793858', '#d7728a', '#3b1930'],
  ]
  function crate(x: number, y: number, n: number) {
    box('#422526', x, y - 20, 66, 27)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 4; k++) {
        const u = x + 10 + k * 15 + rand() * 2,
          v = y - 22 + j * 9 + rand() * 3
        const colors = fruits[n]
        oval(colors[2], u, v + 1, 8.4, 8.1)
        oval(colors[0], u, v - 0.5, 8.1, 7.2)
        oval(colors[1], u - 2, v - 3, 3.8, 2.3, -0.65)
        if (!j && k % 2 === 0) oval('#497142', u + 4, v - 8, 5, 2, -0.5)
      }
    fade('#f8c683', '#8c4d33', x, y, 67, 10)
    box('#562b24', x, y + 8, 67, 1)
    for (const dx of [2, 62]) box('#d99457', x + dx, y - 4, 4, 14)
  }
  function display(x: number, n: number) {
    const pale = kind === 'pharmacy',
      perf = kind === 'cosmetics',
      wine = kind === 'drinks',
      books = kind === 'books'
    const shades = pale
      ? ['#dfebe6', '#c3ded9', '#a5cbdf', '#fff5d3']
      : perf
        ? ['#efc4af', '#ffdbb6', '#d19ca0', '#f9e2dc']
        : wine
          ? ['#3c4842', '#743632', '#366455', '#864232']
          : ['#ae5344', '#e8ad54', '#51797d', '#f9d899', '#a86953', '#e3e3bf']
    fade(pale ? '#327d7b' : '#4a2a2c', pale ? '#69b5a2' : '#99643b', x + 6, 83, 138, 113)
    for (let j = 0; j < 3; j++) {
      const y = 116 + j * 35
      for (let k = 0; k < (books ? 15 : 8); k++) {
        const u = x + 10 + k * (books ? 8.7 : 16.3),
          h = books ? 15 + rand() * 13 : wine ? 18 : 13 + rand() * 10
        const co = shades[(k + j + n) % shades.length]
        box(co, u, y - h, books ? 7.5 : 13, h)
        box('#ffffff54', u + 1, y - h + 1, 1.3, h - 1)
        if (books) box('#fce7b9b8', u, y - 6, 7, 2)
        else {
          if (wine || perf) {
            box(co, u + 3, y - h - 8, 7, 9)
            box(perf ? '#eec072' : bronze, u + 2.5, y - h - 10, 8, 5)
          }
          box(
            pale ? '#218b85' : wine ? milk : perf ? '#bd875c' : '#792f2c',
            u,
            y - h * 0.76,
            13,
            pale ? 3 : 6,
          )
        }
      }
      board(x + 5, y, 140)
    }
    if (pale && n === 1) {
      box('#0b7763', x + 44, 105, 62, 64)
      box('#edfaff', x + 53, 128, 44, 17)
      box('#edfaff', x + 66, 114, 17, 45)
    }
  }
  function outfit(x: number, n: number) {
    const cols = ['#f7e9cf', '#38677a', '#b23e39', '#387464', '#f3b25a', '#895368']
    fade('#dab183', '#704240', x + 6, 84, 137, 110)
    line('#302732', 4, x + 11, 189, x + 11, 93, x + 138, 93, x + 138, 189)
    line('#f5d6a1', 1.8, x + 11, 92, x + 138, 92)
    const count = n === 1 ? 2 : 3
    for (let k = 0; k < count; k++) {
      const u = x + 74 + (k - (count - 1) / 2) * (count === 2 ? 61 : 43)
      const a = (n * 3 + k + variant) % 6,
        col = cols[a]
      const dress = a === 2 || a === 3
      line('#473328', 2.2, u - 3, 97, u - 3, 93, u + 3, 93, u + 3, 97, u, 100, u, 104)
      line('#ecc392', 2, u - 19, 114, u, 103, u + 19, 114)
      shape('#331b2885', u - 8, 110, u + 8, 110, u + 25, 117, u + 19, 170, u - 12, 168, u - 20, 120)
      if (dress) {
        shape(
          col,
          u - 10,
          109,
          u - 5,
          109,
          u,
          117,
          u + 5,
          109,
          u + 10,
          109,
          u + 14,
          121,
          u + 9,
          137,
          u + 22,
          176,
          u - 22,
          176,
          u - 9,
          137,
          u - 14,
          121,
        )
        box('#2a1d2b', u - 10, 134, 21, 4)
        line('#ffdba0', 1.5, u - 20, 173, u + 20, 173)
        for (let t = -1; t <= 1; t++) line('#fff5d738', 3, u + t * 4, 141, u + t * 10, 170)
      } else {
        shape(
          col,
          u - 8,
          107,
          u + 8,
          107,
          u + 20,
          114,
          u + 23,
          148,
          u + 16,
          149,
          u + 12,
          127,
          u + 14,
          160,
          u - 14,
          160,
          u - 12,
          127,
          u - 16,
          149,
          u - 23,
          148,
          u - 20,
          114,
        )
        shape('#2b1c3165', u - 8, 107, u + 8, 107, u, 125)
        shape(milk, u - 9, 108, u, 115, u - 6, 122, u - 13, 111)
        shape(milk, u + 9, 108, u, 115, u + 6, 122, u + 13, 111)
        line('#4a28364d', 1.5, u, 121, u, 159)
        for (let i = 0; i < 4; i++) oval('#4b3941', u + 1, 126 + i * 8, 1.4)
        box('#2f263238', u - 12, 128, 4, 31)
      }
    }
    board(x + 6, 188, 137)
    if (n !== 1)
      for (let i = 0; i < 3; i++)
        for (let k = 0; k < 3; k++) box(cols[(i * 2 + k + n) % 6], x + 13 + i * 42, 170 + k * 6, 36, 5)
  }
  function shoes(x: number, n: number) {
    for (let j = 0; j < 3; j++) {
      const y = 117 + j * 34
      for (let k = 0; k < 2; k++) {
        const u = x + 17 + k * 63,
          co = ['#eeedd9', '#a83d31', '#343340', '#446479'][(k + j + n) % 4]
        shape(
          co,
          u,
          y - 2,
          u,
          y - 19,
          u + 8,
          y - 15,
          u + 18,
          y - 16,
          u + 34,
          y - 9,
          u + 46,
          y - 7,
          u + 49,
          y - 2,
        )
        box(milk, u, y - 5, 49, 5)
        line('#d78e54', 2, u + 13, y - 9, u + 25, y - 11, u + 29, y - 8)
      }
      board(x + 6, y, 136)
    }
  }
  function cut(x: number) {
    fade('#e6dbce', '#84929f', x + 27, 90, 96, 73)
    for (let j = 0; j < 7; j++) for (const dx of [21, 129]) oval('#fff4b5', x + dx, 92 + j * 11, 3)
    board(x + 9, 165, 133)
    box('#d4b387', x + 69, 174, 11, 24)
    oval('#392633', x + 74, 197, 34, 5)
    fade('#634e56', '#241e2d', x + 48, 131, 52, 40)
    for (const dx of [39, 106]) box('#201b27', x + dx, 151, 6, 27)
    fade('#553339', '#171a28', x + 36, 169, 76, 12)
  }
  function screens(x: number, n: number) {
    for (const d of [113, 163]) {
      const phone = n !== 1 && d === 163
      const w = phone ? 24 : 54
      for (let j = 0; j < (phone ? 4 : 2); j++) {
        const u = x + 12 + j * (w + 7)
        box(metal, u, d - 18, w, 34)
        fade('#73c8e2', '#254198', u + 2, d - 16, w - 4, 28)
        shape(
          '#fbbfa1',
          u + 2,
          d + 10,
          u + w * 0.54,
          d - 10,
          u + w - 2,
          d + 7,
          u + w - 2,
          d + 12,
          u + 2,
          d + 12,
        )
        box('#342c38', u + w * 0.5 - 3, d + 15, 6, 6)
      }
      board(x + 6, d + 20, 136)
    }
  }
  function art(x: number, n: number) {
    const a = [
      ['#7abcb1', '#2c584e'],
      ['#e8b379', '#a34f37'],
      ['#a6acba', '#3a4c70'],
    ][n]
    box('#30212d', x + 25, 93, 100, 82)
    box('#fae3bb', x + 29, 97, 92, 73)
    fade(a[0], milk, x + 34, 101, 82, 65)
    oval('#ef9945', x + 55 + n * 16, 119, 11)
    shape(a[1], x + 34, 152, x + 55, 130, x + 78, 141, x + 95, 121, x + 116, 144, x + 116, 166, x + 34, 166)
    shape('#141824a9', x + 34, 162, x + 83, 145, x + 116, 152, x + 116, 166, x + 34, 166)
  }
  function pendant(x: number, y: number) {
    line(metal, 2, x, 67, x, y)
    shape('#352328', x - 6, y - 8, x + 6, y - 8, x + 13, y, x - 13, y)
    oval('#fff4be', x, y, 12, 3)
    pool(x, y, 42, '#ffd88685')
  }
  const cool = ['tech', 'pharmacy', 'salon', 'neutral', 'cosmetics'].includes(kind)
  const wall =
    kind === 'coffee'
      ? '#396058'
      : kind === 'produce'
        ? '#354b32'
        : kind === 'clothing'
          ? '#d29c68'
          : cool
            ? '#688293'
            : kind === 'drinks'
              ? '#6e3146'
              : '#9d593c'
  const casing = cool
    ? '#24394a'
    : kind === 'coffee' || kind === 'produce'
      ? '#203f37'
      : kind === 'clothing'
        ? '#392d37'
        : '#58272c'
  for (let n = 0; n < 3; n++) {
    const x = n * 149
    fade('#201624', wall, x, 64, 150, 139)
    fade('#b07d5d', '#584549', x, 181, 150, 27)
    for (let k = 0; k < 17; k++) box('#fff0af16', x + k * 9, 80, 2, 101)
    pool(x + 73, 108, 92, cool ? '#addef879' : '#ffdc8b77')
    switch (kind) {
      case 'coffee':
        if (n === 1) espresso(x)
        else if (n === variant * 2) chalk(x)
        else sweets(x)
        break
      case 'produce':
      case 'grocery':
        if (kind === 'grocery' && n !== 1) {
          display(x, n)
          break
        }
        for (let j = 0; j < 3; j++)
          for (let k = 0; k < 2; k++) crate(x + 6 + k * 69, 117 + j * 35, (j + k + n) % 4)
        break
      case 'clothing':
        outfit(x, n)
        break
      case 'restaurant':
        // Booths and the table place settings occupy distinct depth layers.
        break
      case 'counter':
        fade('#28232b', '#402b27', x + 13, 88, 124, 38)
        for (let i = 0; i < 4; i++) {
          oval('#d58e40', x + 31 + 29 * i, 103, 11, 7)
          box('#efe3b2', x + 20 + 29 * i, 114, 23, 2)
        }
        counter(x, 161)
        for (let k = 0; k < 3; k++) {
          const u = x + 34 + k * 41
          box('#cd5e38', u - 15, 143, 30, 16)
          box(milk, u - 16, 140, 32, 4)
          oval('#f29b53', u, 138, 15, 4)
        }
        break
      case 'shoes':
        shoes(x, n)
        break
      case 'salon':
        cut(x)
        break
      case 'tech':
        screens(x, n)
        break
      case 'flowers':
        for (let j = 0; j < 3; j++) {
          const y = 155 + j * 20
          plant(x + 29 + 46 * j, y, 1.2, true)
          board(x + 8 + 46 * j, y, 43)
        }
        break
      case 'gelato':
        counter(x, 166)
        for (let j = 0; j < 4; j++) {
          const a = x + 22 + j * 35
          shape('#efb45d', a - 11, 132, a + 11, 132, a, 165)
          oval(['#ff8392', '#89bb8e', '#ffe9b7', '#aa573d'][(j + n) % 4], a, 124, 14)
          oval('#ffebc5a6', a - 5, 119, 5, 4)
        }
        break
      case 'bakery':
      case 'patisserie':
        sweets(x, kind === 'bakery')
        break
      case 'books':
      case 'pharmacy':
      case 'drinks':
      case 'cosmetics':
        display(x, n)
        break
      case 'art':
        art(x, n)
        break
      case 'reception':
        if (n === 1) {
          box('#191924', x + 44, 123, 58, 32)
          box('#2b2024', x + 69, 153, 7, 10)
          counter(x, 163)
          plant(x + 124, 162, 0.7)
        } else {
          art(x, n)
          plant(x + (n ? 111 : 37), 197, 1.3)
        }
        break
      default:
        if (variant === 1 && n === 1) art(x, n)
        else {
          for (let k = 0; k < 13; k++) box('#fbe8c427', x + 6 + 11 * k, 94, 5, 84)
          if ((n + variant) % 3 !== 1) plant(x + 31 + 31 * ((n + variant) % 3), 192, 1.4)
          if (n === 1) {
            box('#2d2832', x + 21, 170, 108, 27)
            board(x + 20, 168, 111)
          }
        }
    }
    pendant(x + (n === 1 ? 74 : 46), n === 1 ? 84 : 88)
    // A highlight over, not behind, the merchandise; substantial timber reveals.
    fade('#0709217f', '#1d1a2d00', x, 66, 149, 28)
    shape('#fffce017', x + 83, 72, x + 118, 72, x + 61, 200, x + 38, 200)
    shape('#e4fffa11', x + 123, 72, x + 131, 72, x + 76, 200, x + 68, 200)
    fade('#2b1a2400', '#17132087', x, 183, 149, 20)
    box('#160f1d', x, 60, 7, 144)
    box('#cda57f', x + 6, 65, 1.6, 136)
    if (n === 2) box('#1c1926', 442, 60, 6, 146)
  }
  fade('#1e1b26', casing, 0, 0, 448, 63)
  for (let x = 12; x < 444; x += 10) box('#f6c18518', x, 4, 2, 55)
  box('#b78b5e', 0, 60, 448, 2)
  box('#16121b', 0, 62, 448, 6)
  box('#ffe5ad', 5, 68, 438, 2)
  box('#221b27', 0, 199, 448, 25)
  box('#e2bd90', 3, 199, 442, 3)
  for (let j = 0; j < 3; j++) box(casing, 5 + j * 149, 203, 141, 18)
  // Preserve a clear glass entrance at the edge without hiding the display.
  box('#261d26', 398, 71, 4, 130)
  box('#3422309c', 402, 71, 40, 128)
  box('#edae6b', 405, 135, 3, 22)
  box('#d6edf233', 402, 109, 41, 5)
}
