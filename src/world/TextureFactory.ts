import * as T from 'three'
import { rng } from './Map'
import type { Interior } from './Storefronts'
import { paintWindow } from './WindowArt'
import { stock } from './Stock'
import { bronze, windowGlass } from './ShopGlass'
import { cutStone, pores } from './Architecture'
import { foliage, bark, grate, tuff, garden, paving, wear } from './StreetArt'
export type Pen = CanvasRenderingContext2D
export function sheet(w = 512, h = 512) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d', { willReadFrequently: true })!
}
const r = rng(12123),
  choice = <T>(a: T[]) => a[Math.floor(r() * a.length)]
const fill = (c: Pen, v: string, x = 0, y = 0, w = c.canvas.width, h = c.canvas.height) => {
  c.fillStyle = v
  c.fillRect(x, y, w, h)
}
const grad = (c: Pen, a: string, b: string, x: number, y: number, w: number, h: number) => {
  const f = c.createLinearGradient(x, y, x, y + h)
  f.addColorStop(0, a)
  f.addColorStop(1, b)
  c.fillStyle = f
  c.fillRect(x, y, w, h)
}
function grain(c: Pen, n: number) {
  const a = c.getImageData(0, 0, c.canvas.width, c.canvas.height),
    d = a.data
  for (let i = 0; i < d.length; i += 4) {
    const q = (r() - 0.5) * n
    d[i] += q
    d[i + 1] += q
    d[i + 2] += q
  }
  c.putImageData(a, 0, 0)
}
function text(c: Pen, label: string, x: number, y: number, size: number, color: string, max = Infinity) {
  c.fillStyle = color
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = '900 ' + size + 'px Arial, sans-serif'
  c.fillText(label, x, y, Math.min(c.canvas.width - 12, max))
}
function glow(c: Pen, label: string, x: number, y: number, size: number, color: string, w?: number) {
  c.shadowBlur = size * 0.38
  c.shadowColor = color
  text(c, label, x, y, size, color, w)
  c.shadowBlur = 5
  text(c, label, x, y, size, color, w)
  c.shadowBlur = 0
  c.globalAlpha = 0.6
  text(c, label, x, y, size, '#ffffff', w)
  c.globalAlpha = 1
}
// Frontages below are shared by many unrelated buildings. Keep their historic
// tuple layout for the lighting code, but never bake a business into the atlas.
// Only the separate, geolocated plaques supply a name.
export const signs = [
  ['', '#ff944e', '#602441'],
  ['', '#ff4aa8', '#351e59'],
  ['', '#94ffd9', '#124045'],
  ['', '#89adff', '#273258'],
  ['', '#ff5f56', '#542234'],
  ['', '#22deff', '#182562'],
  ['', '#a3ffcf', '#124342'],
  ['', '#ffc055', '#7c2823'],
]
// Cast brass rosette for external joinery and the little lights beside doors.
function rosette(c: Pen, x: number, y: number, radius: number, tint: string) {
  c.save()
  c.translate(x, y)
  c.strokeStyle = tint
  c.lineWidth = Math.max(1, radius * 0.071)
  c.beginPath()
  c.arc(0, 0, radius, 0, Math.PI * 2)
  for (let i = 0; i < 8; i++) {
    c.moveTo(0, 0)
    c.quadraticCurveTo(radius * 0.47, -radius * 0.31, radius * 0.87, 0)
    c.quadraticCurveTo(radius * 0.47, radius * 0.31, 0, 0)
    c.rotate(Math.PI / 4)
  }
  c.stroke()
  c.restore()
}
export function tex(c: Pen, color = true) {
  const t = new T.CanvasTexture(c.canvas)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 4
  if (color) t.colorSpace = T.SRGBColorSpace
  return t
}
export class TextureFactory {
  readonly asphalt = this.road(false)
  readonly concrete = this.road(true)
  readonly fronts = Array.from({ length: 12 }, (_, i) => this.front(i))
  readonly blades = signs.map((_, i) => this.blade(i))
  // No random merchandise on unassigned walls. A wide anonymous front uses
  // one texture and two triangles, just like 2.3, even on the software path.
  private readonly unlet = [this.shop('neutral', 0, true), this.shop('neutral', 1, true)]
  readonly shops = signs.map((_, i) => this.unlet[i % 2])
  // Don't allocate every illustrated atlas on top of decoded photos. Keep
  // only the neutral trim and any matching fallback actually requested.
  private readonly windows = new Map<Interior, T.MeshStandardMaterial>()
  private readonly spare = new Map<Interior, T.MeshStandardMaterial>()
  window(kind: Interior, seed: number) {
    const spare = (kind === 'coffee' || kind === 'clothing') && seed % 2
    const cache = spare ? this.spare : this.windows
    let m = cache.get(kind)
    if (!m) {
      m = this.shop(kind, spare ? 1 : 0)
      cache.set(kind, m)
    }
    return m
  }
  readonly tags = ['CITY', 'NITE', 'RIDE', 'WILD'].map((l, i) => this.banner(l, signs[i][1]))
  readonly underground = this.banner('METRO  /  Մ', '#78ffcc')
  readonly hotel = this.banner('CASCADE', '#ff4c87')
  readonly boards = this.banner('AFTER DARK', '#19ffed')
  readonly tower = this.highrise()
  readonly zebra = this.wornPaint()
  readonly dress = this.detail(256, 192, cutStone, 32)
  readonly bronze = bronze()
  readonly shopGlass = windowGlass()
  readonly cover = this.canopy()
  readonly shopCover = this.canopy(1)
  readonly marketCover = this.canopy(2)
  readonly deli = this.fascia()
  readonly tree = [this.crown(0), this.crown(1)]
  readonly shrub = this.crown(2)
  readonly bark = this.detail(128, 256, bark, 73)
  readonly grate = this.detail(128, 128, grate, 23, 0.48)
  readonly column = this.detail(128, 256, (c) => tuff(c, 'column'), 155)
  readonly planter = this.detail(128, 64, (c) => tuff(c, 'planter'), 85)
  readonly curb = this.detail(256, 32, (c) => tuff(c, 'curb'), 92)
  readonly grass = this.detail(256, 256, (c) => garden(c, false), 146)
  readonly water = this.detail(256, 256, (c) => garden(c, true), 146)
  readonly streetName = this.streetSign('Թամանյան')
  readonly sideName = this.streetSign('Կենտրոն')
  private wornPaint() {
    const c = sheet(64, 256),
      p = sheet(64, 256)
    fill(c, '#b2b4b9')
    fill(p, '#aaaaaa')
    for (let i = 0; i < 360; i++) {
      const u = r() * 64,
        v = r() * 256
      c.globalAlpha = 0.11 + r() * 0.54
      fill(c, '#21232b', u, v, r() * 4, r() * 6)
    }
    for (let i = 0; i < 77; i++) fill(c, '#171823', r() < 0.5 ? 0 : 61, r() * 256, 3, r() * 11)
    c.globalAlpha = 1
    grain(c, 46)
    grain(p, 55)
    const m = this.pbr(c, 0.87, 0.024, 0.08, p)
    m.userData.wet = -3
    return m
  }
  private streetSign(value: string) {
    const c = sheet(256, 64)
    fill(c, '#cce0d7')
    fill(c, '#185342', 3, 3, 250, 58)
    text(c, value, 128, 34, 48, '#f1ead3', 231)
    return this.pbr(c, 0.72, 0.031, 0.52)
  }
  private fascia() {
    const c = sheet(512, 96)
    fill(c, '#a6825a')
    fill(c, '#521f1e', 3, 3, 506, 90)
    // Decorative brass inlay on the valance and door below the real plaque.
    grad(c, '#41171d', '#762f2c', 5, 5, 502, 86)
    for (const y of [11, 83]) fill(c, '#ce975d', 14, y, 484, 2)
    for (const x of [19, 292]) {
      fill(c, '#e8bb78', x, 46, 201, 3)
      fill(c, '#9f7041', x + 17, 54, 167, 1.5)
    }
    rosette(c, 256, 48, 28, '#ffda94')
    return this.pbr(c, 0.71, 0.013, 0.88)
  }
  private canopy(variant = 0) {
    const c = sheet(512, 128)
    const rnd = variant ? rng(98 + variant) : r
    const tones = [
      ['#2a101a', '#852731', '#ca4b34'],
      ['#1d1921', '#892939', '#b23f3a'],
      ['#0d1c23', '#24574c', '#386957'],
    ][variant]
    const g = c.createLinearGradient(0, 0, 0, 128)
    g.addColorStop(0, tones[0])
    g.addColorStop(0.68, tones[1])
    g.addColorStop(0.92, tones[2])
    g.addColorStop(1, tones[1])
    c.fillStyle = g
    c.fillRect(0, 0, 512, 128)
    for (let j = 0; j < 512; j += 32) {
      fill(c, '#f6b28243', j, 0, 1.6, 128)
      fill(c, '#19091779', j + 2, 0, 2.2, 128)
      const fold = c.createLinearGradient(j + 4, 0, j + 32, 0)
      fold.addColorStop(0, '#180e1c59')
      fold.addColorStop(0.6, '#ffe4ce0c')
      fold.addColorStop(1, '#12081c36')
      c.fillStyle = fold
      c.fillRect(j + 4, 0, 28, 128)
    }
    for (let j = 0; j < 200; j++) fill(c, '#29171f27', rnd() * 512, 0, rnd() * 4, 128)
    for (let j = 1; j < 127; j += 2) fill(c, '#ffe7c416', 1, j, 510, 0.7)
    fill(c, '#ffcc8c', 0, 122, 512, 1.7)
    if (!variant) grain(c, 11)
    return this.pbr(c, 0.77, 0.032, 0)
  }
  private detail(w: number, h: number, paint: (c: Pen) => void, range: number, alpha = 0) {
    const c = sheet(w, h)
    paint(c)
    const m = new T.MeshStandardMaterial({ map: tex(c), roughness: 0.85, alphaTest: alpha })
    m.userData.range = range
    return m
  }
  private crown(kind: number) {
    const m = this.detail(384, 384, (c) => foliage(c, kind), 73, 0.41)
    m.userData.skin = 'crown'
    return m
  }
  private pbr(c: Pen, rough: number, bump: number, emissive: number, wet?: Pen) {
    const mat = new T.MeshStandardMaterial({
      map: tex(c),
      metalness: wet ? 0.16 : 0.035,
      roughness: rough,
      bumpScale: bump,
      emissive: 0xffffff,
      emissiveIntensity: emissive,
    })
    const w = c.canvas.width,
      h = c.canvas.height
    const range = sheet(w, h),
      glow = sheet(w, h),
      depth = sheet(w, h)
    const src = c.getImageData(0, 0, w, h),
      a = src.data,
      g = glow.createImageData(w, h),
      b = depth.createImageData(w, h),
      v = range.createImageData(w, h)
    for (let i = 0; i < a.length; i += 4) {
      const l = (a[i] * 3 + a[i + 1] * 5 + a[i + 2] * 2) / 10,
        lit = Math.max(a[i], a[i + 1], a[i + 2])
      const s = lit > 120 ? 1 : lit > 85 ? 0.25 : 0.065
      for (let j = 0; j < 3; j++) {
        b.data[i + j] = l
        g.data[i + j] = a[i + j] * s
        v.data[i + j] = 215 - 0.48 * l
      }
      g.data[i + 3] = v.data[i + 3] = b.data[i + 3] = 255
    }
    glow.putImageData(g, 0, 0)
    depth.putImageData(b, 0, 0)
    range.putImageData(v, 0, 0)
    mat.emissiveMap = tex(glow)
    mat.bumpMap = tex(depth, false)
    mat.roughnessMap = tex(wet || range, false)
    return mat
  }
  private road(slab: boolean) {
    const c = sheet(),
      p = sheet()
    fill(p, '#d4d4d4')
    if (slab) {
      paving(c)
    } else {
      fill(c, '#222329')
      for (let i = 0; i < 110; i++) {
        const x = r() * 512,
          y = r() * 512,
          w = 6 + r() * 73,
          h = 3 + r() * 22
        c.beginPath()
        c.ellipse(x, y, w, h, -0.06, 0, 2 * Math.PI)
        c.fillStyle = 'rgba(10,15,29,.3)'
        c.fill()
        p.beginPath()
        p.ellipse(x, y, w, h, -0.06, 0, 2 * Math.PI)
        p.fillStyle = '#252525'
        p.fill()
        for (let j = 0; j < 8; j++)
          fill(c, 'rgba(81,109,160,.14)', x + (r() - 0.5) * w, y + (r() - 0.5) * h, r() * w * 0.45, 0.9)
      }
      for (let i = 0; i < 6300; i++) {
        const u = choice(['#46506a', '#485471', '#0c1020'])
        fill(c, u, r() * 512, r() * 512, r() * 2, 0.8)
      }
    }
    if (!slab) {
      wear(c, p)
      grain(c, 16)
    }
    grain(p, 10)
    const mat = this.pbr(c, slab ? 0.83 : 0.81, slab ? 0.017 : 0.025, 0.09, p)
    mat.userData.wet = slab ? -2 : -1
    return mat
  }
  private front(n: number) {
    const storeys = 3 + Math.floor(n / 3) * 2,
      style = n % 3,
      c = sheet(512, storeys * 112),
      brick = ['#925343', '#996655', '#564e55'][style],
      shade = ['#33212c', '#302638', '#131e32'][style],
      face = ['#c68f71', '#c9a085', '#918990'][style],
      h = c.canvas.height,
      cols = style === 0 ? 5 : style === 1 ? 4 : 6
    fill(c, shade)
    // Flemish bond, pale rusticated masonry or iron-clad factory bays.
    const bw = [21, 37, 29][style],
      bh = [8, 14, 9][style]
    for (let y = 0; y < h; y += bh)
      for (let x = -((y / bh) % 2) * bw * 0.5; x < 512; x += bw) {
        fill(c, brick, x, y, bw - 0.6, bh - 0.6)
        c.globalAlpha = r() * 0.39
        fill(c, r() < 0.5 ? shade : face, x, y, bw - 0.6, bh - 0.6)
        c.globalAlpha = 1
        fill(c, '#ffcc9749', x + 0.6, y + 0.2, bw - 1.2, 0.8)
        fill(c, '#180f2540', x + 0.4, y + bh - 1.4, bw - 0.9, 0.85)
      }
    pores(c, style, n)
    for (let j = 0; j < storeys; j++) {
      const sy = j * 112
      grad(c, '#0b081888', '#100b1800', 0, sy, 512, 17)
      const w = [55, 71, 57][style],
        step = 512 / cols
      for (let i = 0; i < cols; i++) {
        const x = (i + 0.5) * step - w / 2,
          y = sy + 19
        // Under-sill stains and deep reveals; match the vertical bay geometry.
        grad(c, '#100e2088', '#09081e00', x - 5, y + 77, w + 10, 19)
        for (let l = 0; l < 3; l++) grad(c, '#100e2033', '#09081e00', x + r() * w, y + 75, 1 + r() * 5, 40)
        fill(c, shade, x - 6, y - 6, w + 11, 86)
        fill(c, face, x - 6, y - 7, w + 12, 3)
        fill(c, '#0d1024', x - 3, y - 3, w + 6, 81)
        if (style === 0) {
          c.fillStyle = '#ab7563'
          c.beginPath()
          c.ellipse(x + w / 2, y - 5, w * 0.58, 9, 0, Math.PI, 2 * Math.PI)
          c.fill()
          c.fillStyle = shade
          c.beginPath()
          c.ellipse(x + w / 2, y - 4, w * 0.48, 4, 0, Math.PI, 2 * Math.PI)
          c.fill()
          fill(c, face, x + w / 2 - 4, y - 16, 8, 10)
        }
        if (style === 1) {
          fill(c, face, x - 10, y - 11, w + 20, 5)
          for (let k = -1; k <= 1; k += 2) fill(c, face, x + w / 2 - 2 + k * (w / 2 + 6), y - 3, 3, 76)
        }
        const lit = r(),
          cool = lit > 0.91,
          dark = lit < 0.68,
          tint = cool
            ? choice(['#7cc3fd', '#a8a1d7', '#6891b0'])
            : choice(['#ffdf9d', '#ef935b', '#f6c782', '#eda266', '#edb967'])
        if (!dark) {
          c.shadowColor = tint
          c.shadowBlur = 11
          fill(c, tint, x + 2, y + 5, w - 4, 65)
          c.shadowBlur = 0
          grad(c, tint, cool ? '#334670' : '#8a4434', x, y, w, 74)
          if (r() > 0.4) {
            const xx = x + w * (0.23 + 0.5 * r())
            fill(c, '#422a24', xx, y, 1, 17)
            c.shadowBlur = 15
            fill(c, '#fff5c6', xx - 7, y + 16, 14, 5)
            c.shadowBlur = 0
          }
          let f = r()
          if (f < 0.35) for (let a = 0; a < 6; a++) fill(c, '#30142742', x + 1 + (w / 6) * a, y, w / 13, 74)
          else if (f < 0.66) for (let a = 0; a < 8; a++) fill(c, '#38234077', x, y + 5 * a, w, 3)
          else {
            fill(c, '#3c1a225e', x, y, w, r() * 30)
            fill(c, '#311a2c66', x + w * 0.77, y, w * 0.23, 74)
          }
          for (let j = 0; j < 3; j++) {
            let hh = 5 + r() * 20
            fill(c, '#1b172787', x + r() * (w - 15), y + 74 - hh, 8 + r() * 7, hh)
          }
        } else {
          grad(c, '#26304b', '#0e1326', x, y, w, 74)
          fill(c, '#4f526422', x + 3, y + 1, w - 6, 12)
          for (let l = 0; l < 5; l++) fill(c, '#6889b516', x + 1 + r() * (w - 7), y + 3 + r() * 45, 3, 4)
        }
        for (let k = 1; k < (style === 1 ? 3 : 2); k++)
          fill(c, '#141725', x + (k * w) / (style === 1 ? 3 : 2) - 1, y, 2.6, 74)
        fill(c, '#181727', x, y + 31, w, 4)
        if (style === 2) for (let j = 1; j < 4; j++) fill(c, '#1e1c2a', x, y + j * 17, w, 1.7)
        fill(c, '#140e1b', x - 7, y + 74, w + 14, 9)
        fill(c, face, x - 7, y + 74, w + 14, 3)
        // A fine desaturated reflection sits under deep exterior trim.
        grad(c, '#090e20b8', '#0c111800', x, y, w, 14)
        fill(c, '#16142299', x, y, 3, 74)
        fill(c, '#ffe6c141', x + 3, y + 2, 1, 70)
        if (!dark && !cool) {
          for (const dx of [5, 10, w - 12, w - 8]) {
            grad(c, '#ffc68da0', '#b06b4850', x + dx, y + 2, 3.4, 68)
            fill(c, '#4c232b55', x + dx + 3, y + 3, 1.5, 66)
          }
        }
      }
      if (style !== 0 || j % 3 === 0) {
        fill(c, shade, 0, sy + 107, 512, 5)
        fill(c, face, 0, sy + 106, 512, 2)
      }
    }
    for (let i = 0; i <= cols; i++) {
      const x = (i * 512) / cols
      if (style === 0 && i !== 0 && i !== cols) continue
      fill(c, shade, x - 8, 0, 18, h)
      fill(c, brick, x - 7, 0, 14, h)
      fill(c, face, x - 5, 0, 1.9, h)
      if (style === 1) for (let j = 0; j < h; j += 14) fill(c, shade, x - 7, j + 1, 14, 1)
    }
    grad(c, '#10132277', '#18142211', 0, 0, 512, h)
    grad(c, '#28162700', '#0b0e20bb', 0, h - 17, 512, 17)
    grain(c, 9)
    const material = this.pbr(c, 0.85, 0.039, 1.26)
    material.userData.skin = 'facade'
    material.userData.style = style
    return material
  }
  private shop(kind: Interior, variant: number, wide = false) {
    const c = sheet(448, 224)
    if (wide) {
      c.scale(0.5, 1)
      paintWindow(c, kind, variant)
      c.translate(448, 0)
      paintWindow(c, kind, 1 - variant)
    } else {
      paintWindow(c, kind, variant)
      stock(c, kind, variant)
    }
    const map = tex(c)
    map.wrapS = map.wrapT = T.ClampToEdgeWrapping
    // The painted glass supplies its own highlights. Sharing the emissive
    // map avoids three extra GPU textures per kind; daytime reuses the RGB map.
    const material = new T.MeshStandardMaterial({
      map,
      emissiveMap: map,
      emissive: 0xffffff,
      emissiveIntensity: 1.18,
      alphaTest: wide ? 0 : 0.43,
      metalness: 0.035,
      roughness: 0.56,
    })
    material.userData.skin = 'retail'
    material.userData.interior = kind
    material.userData.variant = variant
    return material
  }
  private blade(n: number) {
    const c = sheet(128, 256),
      [, tint, frame] = signs[n]
    // Turn the projecting double-sided sign into an Art Deco wall lantern.
    fill(c, '#151425')
    grad(c, frame, '#211c27', 6, 6, 116, 244)
    grad(c, '#e3a567', '#a3683f', 15, 18, 98, 220)
    fill(c, '#291f28', 18, 21, 92, 214)
    const lamp = c.createRadialGradient(64, 123, 6, 64, 128, 118)
    lamp.addColorStop(0, '#ffe8ae')
    lamp.addColorStop(0.56, tint)
    lamp.addColorStop(1, frame)
    c.fillStyle = lamp
    c.fillRect(24, 27, 80, 202)
    for (const x of [34, 90]) fill(c, '#311d27', x, 27, 4, 202)
    for (const y of [45, 83, 169, 207]) fill(c, '#39262c', 23, y, 82, 5)
    rosette(c, 64, 128, 23, '#4d2931')
    return this.pbr(c, 0.66, 0.01, 2)
  }
  private highrise() {
    const c = sheet(256, 512)
    fill(c, '#131b35')
    for (let j = 0; j < 32; j++)
      for (let i = 0; i < 14; i++)
        fill(
          c,
          choice(['#1e2743', '#202640', '#465a82', '#6982c4', '#fdad6a', '#364668']),
          i * 18 + 3,
          j * 16 + 3,
          11,
          8,
        )
    return this.pbr(c, 0.77, 0.01, 1.3)
  }
  private banner(s: string, v: string) {
    const c = sheet(512, 128)
    fill(c, '#0b132b')
    fill(c, v, 4, 2, 504, 4)
    fill(c, v, 4, 122, 504, 4)
    glow(c, s, 256, 65, 74, v)
    return this.pbr(c, 0.56, 0.015, 2.7)
  }
}
