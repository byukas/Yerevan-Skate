import * as T from 'three'
import { surfaces, rails, railY, slope, rng } from './Map'
import { cube, cone, cylinder, ball, quad, Batch, PagePool, material, part, type Paint } from './Primitives'
import { Neighbours } from './Neighbours'
import { streetDamage } from './StreetDamage'
import { MotorPool } from './MotorPool'
import { signs, TextureFactory } from './TextureFactory'
import type { ShopIndex } from './Frontages'
import { SignPool, installSigns, type Plate } from './ShopSigns'
import { crossedCards } from './StreetArt'
const fruit = new T.IcosahedronGeometry(0.5, 0),
  hoop = new T.TorusGeometry(0.46, 0.035, 4, 14)
const ink = 0x10172a,
  metal = 0x344366,
  edge = 0x7584a5,
  milk = 0xe2e0c0,
  amber = 0xffaa55,
  blue = 0x56fff7,
  pink = 0xff4897
const pi = Math.PI,
  r = rng(621)
const glow = (c: number, n = 2.8) => material(c, n)
const pool = (c: number, n = 0.5) => material(c, n, 1)
const shade = material(0x030717, 0.95, 3)
import { type House, type Strip, grid, idx, regions, park, start, surfaceY } from './Kentron'
import { roadPaint } from './RoadPaint'
import { backdrop, casing, portraitFor } from './CascadePilot'
import { portraitTrim } from './ShopGlass'
import { surrounds, condenser } from './Architecture'
import { station } from './South'
import { stationEntrance } from './Station'
const leaves = crossedCards()
const trunk = new T.CylinderGeometry(0.28, 0.52, 1, 6, 1, true)
const drum = new T.CylinderGeometry(0.5, 0.5, 1, 30)

type Sector = { far: Batch; mid: Batch; close: Batch; distantGlass: Batch; nearGlass: Batch; plates: Plate[] }
const dist = (x: number, z: number, a: number, b: number) => (x - a) ** 2 + (z - b) ** 2
const band = () => new Batch(surfaceY)
const named = (z: number, x: number) =>
  (Math.abs(x - 85) < 50 && Math.abs(z + 131) < 35) || (Math.abs(x + 78) < 5 && z > 579 && z < 682)
export class CityBuilder {
  readonly fixed = new T.Group()
  readonly moving = new T.Group()
  readonly tex = new TextureFactory()
  private b = band()
  private fleet: MotorPool
  private walkers = new Neighbours(this.moving)
  private pool = new PagePool(this.fixed)
  private cache = new Map<number, Sector>()
  private specials = new Map<number, Batch>()
  private plaza = band()
  private cx = Infinity
  private cz = Infinity
  private mist: T.Mesh[] = []
  private queue: Array<[number, number]> = []
  private panels?: SignPool
  constructor(private readonly shops?: ShopIndex) {
    if (shops) this.panels = new SignPool(this.moving)
    this.b = this.plaza
    this.park()
    this.landmarks()
    this.fleet = new MotorPool(this.moving)
    streetDamage.changed = (x, z) => {
      if (this.cache.delete(idx(x, z))) this.cx = this.cz = Infinity
    }
    this.slide(start.x, start.z)
  }
  // Only invalidate already baked crossing sectors, leaving the rest of the
  // neighbourhood and the renderer-owned texture/instance pools intact.
  invalidate(x: number, z: number, size: number) {
    let near = false
    for (let a = x - grid; a < x + size + grid; a += grid)
      for (let b = z - grid; b < z + size + grid; b += grid)
        if (this.cache.delete(idx(a, b)) && dist(a + 16, b + 16, this.cx, this.cz) < 174 ** 2) near = true
    if (near) {
      this.cx = Infinity
      this.cz = Infinity
    }
  }
  private slide(x: number, z: number) {
    if (dist(x, z, this.cx, this.cz) < 13 * 13) return
    this.cx = x
    this.cz = z
    const pages: Array<[number, Sector]> = []
    const touched = new Set<number>()
    this.queue.length = 0
    for (let i = Math.floor(x / grid) - 5; i <= Math.floor(x / grid) + 5; i++)
      for (let j = Math.floor(z / grid) - 5; j <= Math.floor(z / grid) + 5; j++) {
        const X = (i + 0.5) * grid,
          Z = (j + 0.5) * grid,
          d = dist(X, Z, x, z)
        if (d > 154 ** 2) {
          if (d < 178 ** 2 && !this.cache.has(idx(X, Z))) this.queue.push([X, Z])
          continue
        }
        const k = idx(X, Z)
        touched.add(k)
        let page = this.cache.get(k)
        if (!page) {
          page = this.bake(X, Z)
          this.cache.set(k, page)
        }
        pages.push([d, page])
      }
    pages.sort((a, b) => a[0] - b[0])
    const scene: Batch[] = []
    if (dist(x, z, park.x, park.z) < 156 ** 2 || dist(x, z, -78, 630) < 190 ** 2) scene.push(this.plaza)
    for (const [key, b] of this.specials) if (touched.has(key)) scene.push(b)
    for (const [d, v] of pages) {
      scene.push(v.far)
      if (v.distantGlass.count) scene.push(d < 48 ** 2 ? v.nearGlass : v.distantGlass)
      if (d < 95 ** 2) scene.push(v.mid)
      if (d < 48 ** 2) scene.push(v.close)
    }
    const shown = this.pool.show(scene)
    if (this.panels) {
      const plates: Plate[] = []
      for (const [, page] of pages)
        if (shown.has(page.far) && shown.has(page.mid)) plates.push(...page.plates)
      this.panels.show(plates)
    }
    // Bound the cache independently of distance travelled.
    if (this.cache.size > 154) for (const k of this.cache.keys()) if (!touched.has(k)) this.cache.delete(k)
  }
  private bake(x: number, z: number) {
    const p: Sector = {
        far: band(),
        mid: band(),
        close: band(),
        distantGlass: band(),
        nearGlass: band(),
        plates: [],
      },
      q = regions.get(idx(x, z))
    for (let i = Math.ceil((x - 26) / 20) * 20; i < x + 6; i += 20)
      for (let j = Math.ceil((z - 26) / 20) * 20; j < z + 6; j += 20) {
        p.far.slab(i, j, 0, 20, 20, 0, this.tex.concrete, -0.017)
      }
    if (!q) return p
    for (const a of q.strips) this.ribbon(a, p)
    roadPaint(q, p.mid, this.tex)
    for (const a of q.walls) this.house(a, p, x, z)
    for (const [u, v, h, k] of q.trees) {
      if (named(v, u)) continue
      // Open the market's sightline, retaining trees on both sides of the block.
      if (u > 87 && u < 112 && v < -518 && v > -548) continue
      if (Math.abs(u - 93 + (v + 509) * 0.071) < 2 && v < -505 && v > -680) continue
      this.tree(p, u, v, h, k)
    }
    for (const a of q.lights) this.furniture(p, ...a, streetDamage.isBroken(a))
    return p
  }
  private ribbon(r: Strip, p: Sector) {
    const { a, b, w, kind } = r
    if (r.quiet) return
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      len = Math.hypot(dx, dz)
    const U = dx / len,
      V = dz / len,
      x = (a[0] + b[0]) * 0.5,
      z = (a[1] + b[1]) * 0.5
    const path = ['footway', 'steps', 'path', 'track', 'pedestrian', 'bus_stop'].includes(kind)
    const way = kind === 'service' || path ? p.mid : p.far
    const width = w,
      ry = Math.atan2(-dz, dx),
      end = 0.076 + (path ? 0 : Math.min(0.94, w * 0.11))
    if (!path) {
      way.slab(
        a[0] - U * end + V * width * 0.5,
        a[1] - V * end - U * width * 0.5,
        -V * width,
        U * width,
        U * (len + end * 2),
        V * (len + end * 2),
        this.tex.asphalt,
        0.002,
      )
    } else if (w > 8) {
      for (const sign of [-1, 1]) {
        const u = sign * (w * 0.5 - 2.2)
        p.mid.flat(x - u * V, 0.016, z + u * U, len, 0.18, 0x926c54, ry)
        p.mid.flat(x - (u + 0.27) * V, 0.018, z + (u + 0.27) * U, len, 0.087, 0xba916e, ry)
      }
    } else if (w >= 1.2 && len > 1.3) {
      // Dark joints distinguish walking paths from the surrounding square.
      for (const s of [-1, 1])
        p.close.flat(x - s * w * 0.46 * V, 0.003, z + s * w * 0.46 * U, len, 0.081, 0x434256, ry)
    }
  }
  private roofCache = new WeakMap<House, number[][]>()
  private house(b: House, p: Sector, cx: number, cz: number) {
    const { rings, x, z, seed: id } = b
    const key = idx(cx, cz),
      tx = this.tex
    const occupants = this.shops?.get(b.id)
    const opera = b.id === 'r1267677'
    const terminus = b.id === station.id
    const high = opera ? 18 : Math.max(4.1, Math.min(72, b.height))
    const tier = Math.max(0, Math.min(3, Math.round((high - 13) / 6)))
    const roof = surfaceY(x, z) + high
    if (key === idx(x, z)) {
      const ls = rings.map((r) => r.map((a) => new T.Vector2(...a)))
      const verts = rings.flat()
      let tris = this.roofCache.get(b)
      if (!tris) {
        tris = T.ShapeUtils.triangulateShape(ls[0], ls.slice(1))
        this.roofCache.set(b, tris)
      }
      for (const [i, j, k] of tris) {
        const [a, d] = verts[i],
          [g, h] = verts[j],
          [u, v] = verts[k],
          flip = (g - a) * (v - d) > (u - a) * (h - d)
        p.far.tri(
          a,
          d,
          (flip ? u : g) - a,
          (flip ? v : h) - d,
          (flip ? g : u) - a,
          (flip ? h : v) - d,
          0x273047,
          0.03,
          false,
          roof,
        )
      }
      if (high > 12 && b.d > 11 && b.w > 11 && !opera && !terminus) {
        p.mid.put(x, high + 0.7, z, 4.7, 1.31, 2.95, metal)
        for (const s of [-1, 1]) p.mid.put(x + s * 1.16, high + 1.43, z, 1.6, 0.14, 1.6, ink, cylinder)
        if (id % 4 === 1) {
          for (const sx of [-1, 1])
            for (const sz of [-1, 1])
              p.mid.put(x + sx * 0.99, high + 1.35, z + sz * 0.99, 0.22, 2.75, 0.22, ink)
          p.mid.put(x, high + 4.3, z, 3.55, 4, 3.55, 0x583842, cylinder)
          for (let l = 0; l < 3; l++) p.mid.put(x, high + 2.65 + 1.55 * l, z, 3.69, 0.19, 3.69, ink, cylinder)
          p.mid.put(x, high + 6.94, z, 4.14, 1.37, 4.14, 0x354365, cone)
          p.mid.put(x, high + 7.63, z, 0.2, 0.23, 0.2, glow(0xff3955), cylinder)
        }
      }
    }
    for (let n = 0; n < rings.length; n++) {
      const ring = rings[n]
      let area = 0
      for (let j = 0; j < ring.length; j++) {
        const v = ring[j],
          w = ring[(j + 1) % ring.length]
        area += v[0] * w[1] - v[1] * w[0]
      }
      const rev = n === 0 ? area > 0 : area < 0
      for (let j = 0; j < ring.length; j++) {
        const a = ring[rev ? (j + 1) % ring.length : j],
          d = ring[rev ? j : (j + 1) % ring.length]
        const dx = d[0] - a[0],
          dz = d[1] - a[1],
          L = Math.hypot(dx, dz)
        if (L < 0.08) continue
        const panels = Math.max(1, Math.round(L / 15))
        for (let k = 0; k < panels; k++) {
          const u = a[0] + (dx * (k + 0.5)) / panels,
            v = a[1] + (dz * (k + 0.5)) / panels
          if (idx(u, v) !== key) continue
          const w = L / panels,
            ang = Math.atan2(-dz, dx)
          const H = Math.max(3, roof - surfaceY(u, v)),
            storey = Math.min(4.53, H)
          const s =
            b.id === 'w217848033'
              ? 0
              : b.id === 'w33230616' && v > -550
                ? 2
                : b.id === 'w33230616' && v > -565
                  ? 1
                  : (id + 3 * j + 5 * k) % 8
          const plate = n === 0 ? occupants?.get(j + ':' + k) : undefined
          // The real long east face gets its station portico, not anonymous
          // retail. Leave any confirmed tenants (north museum) in place.
          if (terminus && n === 0 && j >= 7 && j < 14 && !plate) {
            p.far.put(u, H * 0.5 - 0.14, v, w + 0.014, H + 0.38, 1, 0xab6e57, quad, ang)
            continue
          }
          // Only an actual greengrocer may spill produce onto the pavement.
          // Tamanyan keeps its deep burgundy awning, not the old grocery stock.
          const sole =
            plate?.plates.length === 1 && plate.plates[0].length === 1
              ? plate.plates[0][0].interior
              : undefined
          const produce = sole === 'produce'
          const deli = !!plate && w >= 9 && H > 6 && (produce || (s === 2 && b.id === 'w33230616'))
          if (plate)
            installSigns(p.mid, p.plates, plate, u, v, ang, w, H, deli, { wall: p.far, tx, close: p.close })
          const style = deli ? 0 : id % 3
          const ex = -dz / L,
            ez = dx / L
          // Frame a real edge, not its axis-aligned bounding box.
          if (!plate) {
            const bg = opera ? 0x685366 : w < 3.4 ? tx.planter : tx.shops[s]
            // The same sheltered depth for otherwise unassigned glass. No
            // name or stock is inferred. Use the old two-triangle proxy at
            // distance instead of adding thousands of full interior sets.
            const bare =
              !opera && !n && w >= 3.4 ? portraitFor({ id: '', interior: 'neutral', tone: 0 }) : undefined
            if (bare) {
              const mount = new T.Matrix4()
                .makeRotationY(ang)
                .scale(new T.Vector3(w + 0.014, storey + 0.35, 1))
                .setPosition(u - ex * 0.006, surfaceY(u, v) + storey * 0.5 - 0.17, v - ez * 0.006)
              const frame = portraitTrim[Number(w >= 10.7)]
              p.nearGlass.matrix(tx.window('neutral', 0), casing, mount)
              p.nearGlass.matrix(bare, backdrop(w + 0.014, storey + 0.35), mount)
              p.nearGlass.matrix(tx.bronze, frame.frame, mount)
              p.nearGlass.matrix(tx.shopGlass, frame.glass, mount)
            }
            const outer = bare ? p.distantGlass : p.far
            outer.put(
              u - ex * 0.006,
              storey * 0.5 - 0.17,
              v - ez * 0.006,
              w + 0.014,
              storey + 0.35,
              1,
              bg,
              quad,
              ang,
            )
          }
          if (H > storey + 0.01)
            p.far.put(
              u,
              storey + (H - storey) * 0.5,
              v,
              w + 0.008,
              H - storey + 0.014,
              1,
              opera ? tx.fronts[1] : tx.fronts[tier * 3 + style],
              quad,
              ang,
            )
          const rows = 3 + tier * 2
          if (!opera && !n && w >= 6 && H - storey > 5.1) {
            const level = (H - storey + 0.014) / rows
            const seed = id + j * 3 + k * 11
            const bays = [5, 4, 6][style]
            // Keep the narrow-depth geometry in the closest page. The
            // original opaque facade remains a complete distant stand-in.
            for (let floor = 0; floor < Math.min(rows, 4); floor++) {
              const base = storey - 0.007 + floor * level
              p.close.put(u, base + level * 0.5, v, w + 0.008, level, 1, tx.dress, surrounds[style], ang)
              if ((seed + floor * 3) % 5 !== 1) continue
              const bay = (seed + floor * 7) % bays
              const off = ((bay + 0.5) / bays - 0.5) * w
              const X = u + (off * dx) / L,
                Z = v + (off * dz) / L
              const y = surfaceY(u, v) - surfaceY(X, Z) + base + level * 0.22
              p.close.put(X, y, Z, Math.min(0.96, (w / bays) * 0.48), 0.67, 1, tx.dress, condenser, ang)
            }
          }
          if (H < 5 || w < 2.4) continue
          p.mid.put(u, H + 0.11, v, w + 0.08, 0.26, 0.42, metal, cube, ang)
          p.mid.put(u, 4.55, v, w + 0.06, 0.26, 0.38, ink, cube, ang)
          if (opera) {
            p.mid.put(
              u - dx / (2 * panels),
              9.4,
              v - dz / (2 * panels),
              1.32,
              17.86,
              1.13,
              tx.column,
              cube,
              ang,
            )
            p.mid.put(u, 15.45, v, w, 0.44, 1.12, 0xd9af81, cube, ang)
            p.mid.put(u + ex * 0.5, 8.4, v + ez * 0.5, w * 0.57, 8.3, 0.28, glow(0xffbe73, 0.75), cube, ang)
            continue
          }
          if (w < 7 || n || H < 6) continue
          if (!deli) {
            const c = plate ? 0xe6b178 : new T.Color(signs[s][1]).getHex()
            p.mid.put(u + ex * 0.28, 3.09, v + ez * 0.28, w, 0.069, 0.31, glow(c, 1.48), cube, ang)
          }
          this.b = deli ? p.mid : p.close
          this.b.frame = new T.Matrix4()
            .makeRotationY(ang)
            .scale(new T.Vector3(w / 15, 1, 1))
            .setPosition(u, 0, v)
          const doors = plate?.plates.length || 0
          const panes = doors ? doors * (w / doors >= 10.7 ? 6 : 3) : 6
          const canvas =
            !!plate &&
            plate.plates.some((tenants) =>
              tenants.some((t) =>
                ['coffee', 'patisserie', 'bakery', 'produce', 'flowers'].includes(t.interior),
              ),
            )
          this.detail(s, style, H - 4.53, (id + j + k) % 8, deli, !!plate, panes, produce, rows, canvas)
          this.b.frame = undefined
        }
      }
    }
  }
  private detail(
    s: number,
    style: number,
    h: number,
    i: number,
    deli: boolean,
    namedShop: boolean,
    panes: number,
    produce: boolean,
    storeys: number,
    canvas: boolean,
  ) {
    const b = this.b,
      tx = this.tex,
      face = 0,
      x = 0,
      z = 0,
      n = 0,
      sign = 1,
      ang = 0
    const neon = deli ? 0xffbf77 : namedShop ? 0xe4ad78 : new T.Color(signs[s][1]).getHex()
    const f = (
      u: number,
      y: number,
      v: number,
      a: number,
      h: number,
      depth: number,
      m: Paint,
      rx = 0,
      rz = 0,
    ) =>
      b.put(
        x + (face ? (n + v) * sign : u * sign),
        y,
        z + (face ? -u * sign : (n + v) * sign),
        a,
        h,
        depth,
        m,
        cube,
        ang,
        rx,
        rz,
      )
    const trim = style === 0 ? 0x552c36 : style === 1 ? 0x938176 : 0x28364d
    if (deli) {
      // A recessed strip of glass behind the projecting windows and awning.
      // The display itself comes from each signed tenant, even on split bays.
      f(0, 3.84, -0.36, 15, 1.18, 0.82, 0x592e2c)
      f(0, 4.12, 0.059, 15, 0.71, 0.17, 0x683430)
      f(0, 4.37, 0.139, 15, 0.092, 0.25, 0x9e7161)
      f(0, 3.38, -0.14, 15, 0.126, 0.35, 0x452622)
      f(0, 3.3, -0.21, 14.62, 0.077, 0.213, glow(0xffdf9d, 2.7))
      f(0, 3.268, 0.82, 15.1, 0.163, 2.16, tx.cover, 0.346)
      f(0, 2.796, 1.831, 15.071, 0.371, 0.155, tx.shopCover)
      f(0, 2.785, 1.925, 4.86, 0.318, 0.063, tx.deli)
      f(0, 2.611, 1.885, 15.047, 0.036, 0.076, 0xb2734f)
      for (let j = 0; j <= panes; j++) {
        const x = 14.76 * (j / panes - 0.5)
        f(x, 1.59, -0.078, 0.142, 3.21, 0.43, 0x321f1e)
        f(x + 0.035, 1.633, 0.137, 0.023, 3.211, 0.027, 0xb7814e)
        if (j === panes || j === 0) {
          f(x, 1.694, -0.156, 0.34, 3.43, 0.541, 0x4a3d36)
          f(x, 0.33, -0.091, 0.42, 0.651, 0.649, 0x695347)
        }
      }
      f(0, 0.135, -0.09, 14.9, 0.264, 0.43, 0x742c29)
      f(0, 0.292, -0.08, 14.9, 0.071, 0.51, 0xc59161)
      if (produce) {
        // Forecourt bins of citrus, green apples and tomatoes.
        const u = face ? 1.25 : 3.08
        for (let j = 0; j < 3; j++) {
          const p = u + 0.94 * (j - 1)
          f(p, 0.391, 0.439, 0.92, 0.726, 0.75, 0x804d32)
          for (let k = 0; k < 4; k++) f(p, 0.134 + k * 0.18, 0.832, 0.901, 0.127, 0.059, 0xc78654)
          for (let k = 0; k < 4; k++)
            for (let bin = 0; bin < 2; bin++) {
              const a = p + (k - 1.5) * 0.207,
                v = 0.32 + bin * 0.241
              b.put(
                x + (face ? (n + v) * sign : a * sign),
                0.787 + ((k + j) % 3) * 0.034,
                z + (face ? -a * sign : (n + v) * sign),
                0.243,
                0.219,
                0.253,
                [0xc54628, 0xefa43c, 0xa8c64c][j],
                fruit,
              )
            }
          f(p, 0.715, 0.882, 0.289, 0.162, 0.036, 0xeee1c0)
        }
      }
      for (const v of [1.1, 4]) {
        b.flat(
          x + (face ? (n + v) * sign : 0),
          0.037,
          z + (face ? 0 : (n + v) * sign),
          17,
          v === 4 ? 6.2 : 5.7,
          pool(0xffb572, v === 4 ? 0.16 : 0.42),
          ang,
        )
      }
    } else {
      f(0, 3.18, 0.26, 14.86, 0.16, 0.6, 0x1a1427)
      f(0, 3.09, 0.54, 14.72, 0.047, 0.063, glow(neon, 1.4))
      if (canvas || s === 0 || s === 4 || s === 7) {
        const cloth = (s === 4 || s === 0) && !canvas ? tx.marketCover : tx.shopCover
        // Two continuous canvases replace 30 separate painted blocks.
        f(0, 2.995, 0.669, 15.01, 0.095, 1.53, cloth, 0.267)
        f(0, 2.65, 1.393, 15.01, 0.29, 0.09, cloth)
        f(0, 2.519, 1.446, 15.01, 0.023, 0.02, 0xd49a58)
      }
      // Deep shop surrounds, masonry piers, a single brass-handled entrance.
      if (!namedShop)
        for (let j = 0; j <= panes; j++) {
          const offset = 14.72 * (j / panes - 0.5)
          f(offset, 1.52, 0.052, 0.175, 3.02, 0.169, 0x141424)
          f(offset, 0.25, 0.12, 0.26, 0.51, 0.23, trim)
        }
      if (!namedShop) {
        const door = s % 2 ? 3.67 : -3.67
        f(door - 0.77, 1.14, 0.157, 0.064, 0.6, 0.063, 0xe2ad6d)
        f(door, 0.087, 0.19, 2.33, 0.13, 0.52, metal)
      }
      if (!namedShop && ((i + face) % 2 === 0 || s === 0)) {
        const side = face ? 5.5 : -5.5
        for (const y of [4.88, 6.86]) f(side, y, 0.84, 0.126, 0.104, 1.89, ink)
        f(side, 5.87, 1.35, 0.22, 2.27, 1.21, tx.blades[s])
      }
    }
    // The facade and its sill courses share the same integer floor count.
    const dy = h / storeys
    for (let j = 1; j < storeys; j++) {
      f(0, 4.53 + j * dy, 0.076, 14.97, 0.149, 0.201, trim)
    }
    const bays = [5, 4, 6][style]
    for (let k = 0; k <= bays; k++) {
      if (style === 0 && k !== 0 && k !== bays) continue
      f((k * 14.54) / bays - 7.27, 4.58 + h * 0.5, 0.081, 0.34, h, 0.249, trim)
    }
    f(0, h + 4.37, 0.154, 15, 0.2, 0.41, trim)
    // Wash a limited part of the wall above the marquee.
    if (!deli) f(0, 5.61, 0.21, 12.8, 3.48, 0.001, material(neon, 0.051, 1))
    b.flat(
      x + (face ? (n + 1.25) * sign : 0),
      0.03,
      z + (face ? 0 : (n + 1.25) * sign),
      13.3,
      6,
      pool(neon, deli ? 0.093 : 0.23),
      ang,
    )
    b.flat(
      x + (face ? (n + 6.7) * sign : 0),
      0.011,
      z + (face ? 0 : (n + 6.7) * sign),
      8,
      12,
      material(neon, 0.12, 5),
      ang,
    )
    if ((i + face) % 3 !== 0) return
    const floors = Math.min(storeys, 5)
    for (let j = 0; j < floors; j++) {
      const y = 4.59 + dy * (j + 0.15),
        hand = j % 2 ? 1 : -1
      f(-1.25, y, 0.71, 4.86, 0.118, 1.4, ink)
      for (const rail of [0.31, 0.94]) f(-1.25, y + rail, 1.38, 4.83, 0.068, 0.06, ink)
      for (let k = -4; k <= 4; k++) f(-1.25 + k * 0.587, y + 0.48, 1.38, 0.055, 0.96, 0.047, ink)
      if (j + 1 < floors) {
        for (const v of [0.55, 1.11])
          f(-1.25, y + dy * 0.5, v, 0.069, Math.hypot(3.68, dy), 0.054, ink, 0, -hand * Math.atan2(3.68, dy))
        for (let step = 1; step < 9; step++)
          f(-1.25 + hand * 3.68 * (step / 9 - 0.5), y + (dy * step) / 9, 0.84, 0.32, 0.061, 0.62, ink)
      }
      if (j === 0 && !namedShop) {
        for (const u of [-3.72, -3.15]) f(u, y - 1.1, 1.24, 0.075, 2.21, 0.06, ink)
        for (let k = 0; k < 6; k++) f(-3.43, y - 0.31 * k - 0.32, 1.24, 0.58, 0.073, 0.064, ink)
      }
    }
  }
  private park() {
    const tx = this.tex,
      b = this.b
    for (const s of surfaces) {
      const steps = s.kind === 'steps',
        n = steps ? 12 : s.kind === 'ledge' ? 1 : 18
      for (let j = 0; j < n; j++) {
        const dz = s.d / n,
          z = s.z - s.d * 0.5 + (j + 0.5) * dz,
          y = slope(s, z),
          a = slope(s, z - dz * 0.5),
          c = slope(s, z + dz * 0.5)
        const slopeY = steps ? 0 : a - c,
          hyp = Math.hypot(slopeY, dz)
        const wall = steps ? y : Math.max(0.01, Math.min(a, c) - 0.02)
        b.put(s.x, wall * 0.5, z, s.w, wall, dz + 0.002, metal)
        b.put(
          s.x,
          y + 0.016,
          z,
          s.w,
          0.053,
          hyp + 0.002,
          steps ? (j % 2 ? 0x99a0ab : edge) : 0x878aa4,
          cube,
          0,
          Math.atan2(slopeY, dz),
        )
      }
      if (s.kind === 'ledge') {
        b.put(s.x, s.h + 0.024, s.z, s.w, 0.073, s.d, 0x858fa9)
        b.put(s.x, s.h - 0.12, s.z, s.w + 0.02, 0.09, s.d + 0.02, glow(0xbfff68, 1))
      }
      if (s.kind === 'quarter') {
        const cl = s.dir === 1 ? pink : blue
        b.put(s.x, s.h - 0.15, s.z + 2.47 * s.dir!, s.w, 0.25, 0.2, glow(cl))
        b.flat(s.x, 0.041, s.z - s.dir! * 2.85, 19, 8, pool(cl, 0.53))
        for (let n = -1; n <= 1; n += 2) {
          const X = s.x + n * 7.6
          b.put(X, 1.35, s.z + s.dir! * 2.46, 0.24, 2.72, 0.25, ink)
          b.put(X, 2.91, s.z + s.dir! * 2.46, 0.48, 0.63, 0.52, glow(cl), cylinder)
        }
      }
    }
    for (const line of rails) {
      const { x, z, y, end, ey } = line
      const dz = z - end,
        dy = y - ey,
        rx = -Math.atan2(dy, dz)
      b.put(
        x,
        (y + ey) * 0.5,
        (z + end) * 0.5,
        0.13,
        0.15,
        Math.hypot(dz, dy),
        glow(0x8affff, 1.6),
        cube,
        0,
        rx,
      )
      for (let u = 0.06; u < 1; u += 0.22) {
        const w = z - dz * u,
          t = railY(line, w)
        b.put(x, t * 0.5, w, 0.095, t, 0.1, ink)
      }
    }
    // Paint the takeoff cue directly on the approach; tie it to the actual slope.
    const at = surfaces.find((s) => s.kind === 'approach')!
    for (let i = 0; i < 3; i++)
      b.put(
        park.x + 17.1,
        slope(at, park.z + 12.62 + i * 0.21) + 0.086,
        park.z + 12.62 + i * 0.21,
        3.5,
        0.033,
        0.083,
        glow(i === 0 ? blue : milk, 1),
      )
    b.frame = new T.Matrix4().makeTranslation(park.x, 0, park.z)
    for (const s of [-1, 1]) {
      b.flat(s * 9, 0.042, -s * 5.8, 6.4, 1.86, tx.boards, (s * Math.PI) / 2)
      b.flat(s * 9, 0.025, -s * 5.8, 9.5, 8.7, pool(blue, 0.49))
      for (let i = 0; i < 6; i++) b.flat(s * (5.95 + i * 0.67), 0.048, -s * 8.03, 0.34, 1.1, 0xd2ee71, -0.32)
    }
    b.flat(0, 0.994, 0, 4.85, 1.47, tx.tags[2])
    // A lit station canopy, steel fence, descent by the plaza's eastern edge.
    const x = 14.58,
      z = 4.35
    b.put(x, 0.15, z, 1.37, 0.32, 13, ink)
    for (let i = 0; i <= 12; i++) b.put(x, 0.79, z - 6 + i, 0.13, 1.43, 0.13, 0x174743)
    b.put(x, 1.39, z, 0.17, 0.16, 12.24, 0x28867a)
    for (const dz of [2.9, 5.48]) {
      b.put(x, 1.83, z + dz, 0.18, 3.74, 0.18, ink)
      b.put(x, 3.73, z + dz, 0.59, 0.59, 0.59, glow(0x49ffbd, 2), ball)
      b.put(x, 3.43, z + dz, 0.41, 0.2, 0.41, 0x19533d, cylinder)
    }
    b.put(x, 3.07, z + 4.1, 0.27, 0.92, 3.68, tx.underground)
    b.put(x, 2.38, z + 4.1, 0.27, 0.33, 3.6, glow(0xcfffea))
    for (const a of [-1, 1])
      for (const d of [-1, 1]) {
        const v = a * 12,
          q = d * 13
        b.put(v, 0.31, q, 2.48, 0.61, 2.32, tx.planter)
        for (let j = -1; j <= 1; j++)
          b.put(v + j * 0.52, 1.24, q, 1.41, 1.6 - r() * 0.37, 1.41, tx.shrub, leaves, j * 0.47)
      }
    b.frame = undefined
  }

  private tree(p: Sector, x: number, z: number, height: number, k: number) {
    const h = Math.max(3.95, Math.min(8.1, height * 0.82))
    const b = p.mid,
      tx = this.tex
    // Vary width, offset and proportions from the existing map seed, so a
    // neighbourhood looks identical after paging out and back in.
    const spread = h * (0.79 + ((k * 37) % 13) * 0.018)
    const size = h * (0.76 + ((k * 19) % 9) * 0.013)
    const angle = k * 0.6261
    const width = 0.23 + Math.max(0, h - 4) * 0.036
    // Keep trees at the same coordinates, lift the low canopy near the
    // Tamanyan entrance so the first projecting letters remain visible.
    const lift = x > 88 && x < 94 && z < -509 && z > -532 ? 2.08 : 0
    b.put(x, h * 0.231 + lift * 0.5, z, width, h * 0.466 + lift, width, tx.bark, trunk, angle)
    b.put(x, h * 0.32 + size * 0.5 + lift, z, spread, size, spread, tx.tree[k % 2], leaves, angle)
    p.close.flat(x, 0.035, z, 1.32, 1.32, tx.grate)
    p.close.flat(x, 0.064, z, 3.35, 2.93, shade)
  }
  private furniture(p: Sector, x: number, z: number, angle: number, side: number, k: number, broken = false) {
    this.b = p.mid
    const m = new T.Matrix4().makeRotationY(-angle - pi / 2).setPosition(x, 0, z)
    this.b.frame = m
    this.lamp(0, 0, side)
    this.b.frame = undefined
    const b = p.close
    b.frame = m
    const s = side
    if (broken) {
      // Settled fragments remain in the same sector, out of the driving footprint.
      if (k % 2) {
        for (let i = 0; i < 4; i++)
          b.put(
            (i - 1.5) * 0.36,
            0.12 + (i % 2) * 0.11,
            -2.47 + i * 0.13,
            0.16,
            0.105,
            1.55 + i * 0.14,
            i % 2 ? 0xbe835c : 0x915d3e,
            cube,
            (i - 1.5) * 0.31,
            0.08,
            -0.05,
          )
        b.put(0.33, 0.12, -3.3, 0.44, 0.09, 0.43, ink, cube, 0.45)
      } else {
        b.put(0.43, 0.34, 1.68, 0.577, 1.02, 0.795, 0x354c72, cube, 0.12, 0.12, 1.27)
        b.put(0.93, 0.096, 1.38, 0.43, 0.12, 0.47, ink, cube, 0.53, 0.17)
        b.put(-0.37, 0.082, 1.64, 0.47, 0.09, 0.42, 0xe4dfd5, cube, 0.37)
      }
    } else if (k === 3 || k === 1) {
      for (let j = 0; j < 3; j++) b.put(s * 0.23, 0.44 + j * 0.161, -2.47, 0.125, 0.129, 2.29, 0xae6a42)
      b.put(0, 0.414, -2.47, 0.64, 0.117, 2.31, 0xc68856)
      for (const q of [-1, 1]) b.put(0.04 * s, 0.19, -2.47 + q * 0.83, 0.62, 0.382, 0.15, ink)
      b.flat(0, 0.041, -2.47, 1.2, 2.91, shade)
    } else if (k === 2 || k === 4) {
      b.put(0, 0.505, 1.57, 0.577, 1.02, 0.795, 0x354c72)
      b.put(0, 1.025, 1.57, 0.577, 0.804, 0.799, 0x354c72, cylinder, 0, 0, pi / 2)
      b.put(-s * 0.298, 1.059, 1.57, 0.028, 0.119, 0.566, ink)
      b.put(-s * 0.306, 0.737, 1.57, 0.032, 0.194, 0.361, 0xe4dfd5)
      b.flat(0, 0.063, 1.57, 1.51, 1.49, shade)
    } else {
      b.put(0, 0.422, 1.35, 0.297, 0.874, 0.301, 0xb02b23, cylinder)
      b.put(0, 0.843, 1.35, 0.43, 0.096, 0.43, 0xdd3426, cylinder)
      b.put(0, 0.944, 1.35, 0.344, 0.249, 0.344, 0xca4030, cone)
      b.put(0, 0.674, 1.35, 0.526, 0.157, 0.186, 0xe64643)
    }
    if (k === 1 || k === 4) {
      const x = 0,
        z = 2.48
      for (const s of [-1, 1]) {
        b.put(x, 0.37, z + s * 0.56, 0.682, 0.682, 0.061, ink, hoop, pi / 2)
        for (let i = 0; i < 6; i++)
          b.put(x, 0.37, z + s * 0.56, 0.018, 0.624, 0.014, edge, cube, 0, (i * pi) / 6)
      }
      for (const [v, y, h, a] of [
        [-0.426, 0.637, 0.71, 0.43],
        [-0.058, 0.868, 0.634, 1.56],
        [0.19, 0.6, 0.671, 0.33],
        [0.417, 0.608, 0.62, -0.583],
        [0.092, 0.587, 0.82, -0.886],
        [0.32, 0.348, 0.481, 1.57],
      ])
        b.put(x, y, z + v, 0.065, h, 0.066, 0xb33925, cube, 0, a)
      b.put(x, 1.067, z - 0.289, 0.512, 0.076, 0.071, ink)
      b.put(x, 1.009, z + 0.32, 0.187, 0.091, 0.351, ink)
    }
    b.frame = undefined
  }
  private lamp(x: number, z: number, s: number) {
    const b = this.b
    b.put(x, 2.46, z, 0.15, 4.94, 0.15, 0x25253a)
    b.put(x, 0.57, z, 0.37, 1.15, 0.37, ink, cylinder)
    b.put(x - 0.53 * s, 4.92, z, 1.2, 0.12, 0.14, 0x474957)
    b.put(x - s, 4.91, z, 0.71, 0.32, 0.71, metal, cone)
    b.put(x - s, 4.64, z, 0.45, 0.36, 0.45, glow(amber, 4), cylinder)
    b.flat(x - 1.75 * s, 0.049, z, 12, 12, pool(amber, 0.39))
    b.flat(x - 2 * s, 0.054, z, 3, 11, material(0xffe0a4, 0.13, 5))
    for (const a of [0, pi / 2]) b.put(x - s, 2.37, z, 4.65, 4.56, 1, material(amber, 0.18, 2), quad, a)
  }
  private landmarks() {
    const at = (x: number, z: number) => {
      const key = idx(x, z)
      let b = this.specials.get(key)
      if (!b) {
        b = band()
        this.specials.set(key, b)
      }
      return b
    }
    stationEntrance(at(station.x, station.z))
    // Lower Cascade stair flights and garden: align with mapped stairways.
    for (let j = 0; j < 13; j++) {
      const z = -695 - j * 17,
        x = 129 + j * 0.98,
        b = at(x, z)
      b.put(x, 1.8, z, 23, 4.9, 16.9, this.tex.planter, cube, -0.057)
      for (const d of [-1, 1]) {
        b.put(x + 12 * d, 2.5, z, 1.38, 6.7, 17.21, 0xd0a486, cube, -0.057)
        b.put(x + 19 * d, 0.7, z, 0.49, 1.9, 17.3, 0xd0a486, cube, -0.057)
        b.put(x + 19 * d, 1.66, z, 0.49, 0.091, 17.31, glow(0xf7b76b, 1.46), cube, -0.057)
        for (let k = 0; k < 10; k++)
          b.put(
            x + d * 15.7 + (k - 4.5) * 0.095,
            -0.18,
            z + (4.5 - k) * 1.7 + 0.056 * d * 15.7,
            6.79,
            0.47,
            1.711,
            0xb18e76,
            cube,
            -0.057,
          )
      }
      if (j % 2 === 0)
        for (let k = -4; k <= 4; k++) {
          b.put(x + k * 2.41, 2.22, z + 8.66, 1.61, 3.55, 0.37, 0x32566c)
          b.put(x + k * 2.41, 3.96, z + 8.93, 1.68, 0.117, 0.85, glow(0xffbd75, 2))
        }
    }
    for (let j = 0; j < 9; j++) {
      // Narrow the two garden beds framing the actual Isahakyan carriageway.
      // The old evenly spaced rectangles intruded into both outer lanes.
      const nearStreet = j === 3 || j === 4,
        depth = nearStreet ? 0.745 : 1,
        z = j === 3 ? -609.3 : j === 4 ? -587.1 : -658 + j * 17,
        x = 127 - j * 1.08,
        b = at(x, z)
      for (const s of [-1, 1]) {
        const v = x + s * 8.85
        b.put(v, 0.18, z, 9.46, 0.44, 14.54 * depth, this.tex.planter, cube, -0.06)
        b.put(v, 0.43, z, 8.73, 0.168, 13.94 * depth, this.tex.grass, cube, -0.06)
        b.put(v, 0.593, z, 5.4, 0.17, 8.21 * depth, j % 2 ? this.tex.grass : this.tex.water, cube, -0.06)
        // Low boxed plantings along the garden. Keep the mapped plaza clear.
        for (const d of [-1, 1]) {
          b.put(v + s * 3.45, 1.07, z + d * 5.62 * depth, 1.74, 1.44, 1.74, this.tex.shrub, leaves, j * 0.21)
        }
      }
      b.put(x, 0.54, z, 1.28, 1.08, 1.28, 0x573e44)
      b.put(x, 1.72, z, 1.06, 1.45, 1.13, 0x795441, fruit, j, 0.33)
      b.flat(x, 0.043, z, 5, 5, pool(amber, 0.42))
    }
    // The two rotundas of the Opera and a ring of lit stone columns.
    const o = at(92, -224)
    for (const s of [-1, 1]) {
      const x = 92 - 1.24 * s,
        z = -224 + 19 * s
      for (const [d, h, y, c] of [
        [64.5, 1.65, 18.3, 0xb88668],
        [60, 2.8, 20.3, 0x8f655e],
        [57.3, 0.57, 22, 0xcca577],
        [50.7, 2.59, 23.5, 0x604855],
      ]) {
        o.put(x, y, z, d, h, d, c, drum)
      }
      for (let i = -9; i <= 9; i++) {
        const a = (i * pi) / 19 - 0.062 * s,
          X = x + Math.sin(a) * 34,
          Z = z + s * Math.cos(a) * 34
        o.put(X, 10.11, Z, 1.43, 17.4, 1.9, this.tex.column, cube, s * a)
        o.put(X, 18.3, Z, 5.74, 0.92, 2.2, 0xbd8b73, cube, s * a)
        o.put(X, 17.73, Z, 5.7, 0.09, 2.4, glow(0xffc06f, 1.52), cube, s * a)
        o.flat(X, 0.042, Z, 6.7, 8.64, pool(amber, 0.44))
      }
    }
    o.put(92, 25, -224, 44, 9.31, 30.4, 0xb18772, cube, -0.064)
    o.put(92, 30.37, -224, 39.8, 2.19, 28.3, 0x825a54, cube, -0.064)
    for (let i = -4; i <= 4; i++) o.put(92 + i * 4.11, 31.37, -224, 0.42, 0.72, 28.4, 0xc99e7e, cube, -0.064)
    // Republic Square: clock and fountain court.
    const clock = at(-14, 717)
    for (const [d, h, y, c] of [
      [21, 24, 11, 0xa96658],
      [22.09, 1.1, 23.55, 0xdfad7e],
      [19.35, 6.44, 27.17, 0xc07f65],
      [20.12, 0.78, 30.66, 0xe0bf81],
      [16.6, 2.71, 32.38, 0x674956],
    ])
      clock.put(-14, y, 717, d, h, d, c, drum)
    for (let i = 0; i < 18; i++) {
      const a = (i * pi) / 9
      clock.put(-14 + 10.2 * Math.cos(a), 11.55, 717 + 10.2 * Math.sin(a), 0.63, 22.3, 0.54, 0xe1ae81)
    }
    clock.put(-23.26, 27.18, 713.5, 5.26, 0.54, 5.26, glow(0xffdb86, 1.66), drum, 1.19, pi / 2)
    clock.put(-23.62, 27.7, 713.42, 0.22, 1.56, 0.21, ink)
    clock.put(-23.6, 26.99, 713.84, 0.22, 0.19, 1.77, ink)
    // A row of festival lanterns and alternating pools of light frame the
    // real square without touching the four landing volumes or the carriageway.
    for (const z of [663, 649, 631, 613, 595]) {
      for (const sign of [-1, 1]) {
        const x = -78 + sign * 10.3
        this.b = at(x, z)
        this.lamp(x, z, sign)
        const b = this.b
        b.put(x, 0.234, z - 3.1, 1.41, 0.46, 2.49, this.tex.planter)
        for (let i = -1; i <= 1; i++)
          b.put(
            x,
            0.88,
            z - 3.1 + 0.719 * i,
            1.39,
            1.41 - 0.26 * Math.abs(i),
            1.39,
            this.tex.shrub,
            leaves,
            i * 0.57,
          )
        b.flat(x - sign * 2.1, 0.04, z - 1, 7.63, 9.23, pool(z % 3 === 1 ? blue : amber, 0.21))
      }
    }
    for (const s of [-1, 1]) {
      const x = park.x + s * 22
      const b = at(x, park.z)
      for (let j = -1; j <= 1; j++) {
        this.b = b
        this.lamp(x, park.z + 11 * j, s)
        b.flat(x, 0.047, park.z + 11 * j, 10.15, 9.2, pool(s === 1 ? blue : pink, 0.31))
      }
    }
    const sq = at(-82, 597)
    for (let j = -6; j < 7; j++) {
      const x = -84 + j * 3.6,
        z = 578 + j * 3.69
      if (Math.abs(x + 78) < 4) continue
      sq.put(x, 0.09, z, 5.12, 0.28, 13.16, this.tex.water, cube, -0.792)
      sq.put(x, 0.39, z, 2.51, 0.84, 2.43, 0x327b8b, drum)
      sq.put(x, 0.87, z, 1.54, 0.26, 1.54, glow(0x7aeeff, 1.16), drum)
      sq.flat(x, 0.44, z, 4, 4, pool(blue, 0.46))
      for (let i = -1; i <= 1; i++) {
        const h = 1.37 + 0.84 * Math.abs(Math.sin(2.11 * j + i * 0.9))
        for (let a of [0.35, 1.94])
          sq.put(
            x + 0.52 * i,
            h * 0.5 + 0.76,
            z - 0.55 * i,
            0.94,
            h + 0.35,
            1,
            material(0x60f4ff, 0.79, 2),
            quad,
            a,
          )
        sq.put(x + 0.52 * i, h * 0.5 + 0.76, z - 0.55 * i, 0.047, h, 0.042, glow(0x9afeff, 1.71))
      }
    }
    const b = at(104, -666)
    b.put(104, 5.38, -667.7, 13.6, 2.36, 0.51, this.tex.hotel)
    b.put(104, 3.96, -667.7, 13.9, 0.22, 2.32, glow(pink, 1.88))
    for (const s of [-1, 1]) b.put(104 + s * 6.32, 2, -667.7, 0.31, 4, 0.32, ink)
    b.flat(104, 0.05, -665, 18, 10, pool(pink, 0.49))
    for (const [x, z] of [
      [95, -515],
      [95, -540],
      [98, -568],
      [68, 134],
      [57, 271],
      [84, -113],
      [-93, 645],
    ]) {
      const b = at(x, z)
      b.put(x, 0.021, z, 1.12, 0.052, 1.12, ink, cylinder)
      for (let j = 0; j < 4; j++) {
        const p = part(this.moving, x, 0, z, 1, 1, 1, material(0xcab9ff, 0.29, 1), quad)
        p.userData.anchor = { x, z, y: surfaceY(x, z) }
        this.mist.push(p)
      }
    }
  }
  animate(t: number, cam: T.Camera, day = false) {
    const c = cam.position
    this.slide(c.x, c.z)
    this.panels?.update(cam, t, day)
    if (this.queue.length) {
      const [u, v] = this.queue.pop()!
      if (!this.cache.has(idx(u, v))) this.cache.set(idx(u, v), this.bake(u, v))
    }
    this.fleet.tick(cam)
    this.walkers.tick(t, cam, day)
    for (let i = 0; i < this.mist.length; i++) {
      const m = this.mist[i],
        a = m.userData.anchor
      m.visible = dist(a.x, a.z, c.x, c.z) < 36 ** 2
      if (!m.visible) continue
      const u = (i * 0.271 + t * 0.39) % 1
      m.position.set(a.x + Math.sin(t + u * 4) * u * 0.43, a.y + u * 2.05, a.z)
      m.scale.setScalar(0.36 + u * 1.32)
      m.quaternion.copy(cam.quaternion)
    }
  }
}
