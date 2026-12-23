import * as T from 'three'
import type { Tenant } from './Frontages'
import { Joinery, type Tile } from './ShopRooms'
import { interiors, type Interior } from './Storefronts'

// The original Cascade image stays exclusive to that venue. All other photos
// are trade illustrations, never guesses about the identity of a neighbour.
export const cascadeVenue = 'n4239021713'
const variants = ['coffee', 'clothing', 'restaurant', 'patisserie'] as const
type Key = Interior | typeof cascadeVenue | `${(typeof variants)[number]}-2`
const second = new Map<Interior, Key>(variants.map((k) => [k, `${k}-2`]))
const photos = new Map<Key, T.MeshStandardMaterial>()
let loading: Promise<void> | undefined

async function decode(key: Key) {
  try {
    const img = new Image()
    const special = key === cascadeVenue
    img.src =
      (import.meta.env?.BASE_URL ?? '/') + (special ? 'cascade-interior.webp' : 'interiors/' + key + '.webp')
    await img.decode()
    const c = document.createElement('canvas')
    // Shared across the city, all crops and both lighting modes. All mip
    // levels down to 32px have even pixel counts for the WASM sampler.
    c.width = special ? 1344 : 648
    c.height = special ? 498 : 240
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const map = new T.CanvasTexture(c)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 4
    const mat = new T.MeshStandardMaterial({
      map,
      emissiveMap: map,
      emissive: 0xffffff,
      emissiveIntensity: 0.83,
      roughness: 0.9,
    })
    mat.userData.skin = 'retail'
    mat.userData.photo = key
    mat.userData.interior = special ? 'coffee' : key.replace(/-2$/, '')
    photos.set(key, mat)
  } catch {
    // Keep that trade's procedural art if one local image fails to decode.
  }
}

export function loadPhotoFronts(): Promise<void> {
  return (loading ??= (async () => {
    const queue: Key[] = [cascadeVenue, ...interiors, ...second.values()]
    async function worker() {
      while (queue.length) await decode(queue.shift()!)
    }
    await Promise.all(Array.from({ length: 4 }, worker))
  })())
}

export function portraitFor(t: Pick<Tenant, 'id' | 'interior' | 'tone'>) {
  if (t.id === cascadeVenue && photos.has(cascadeVenue)) return photos.get(cascadeVenue)
  const other = second.get(t.interior)
  return (
    (other && t.tone % 2 ? photos.get(other) : undefined) ??
    photos.get(t.interior) ??
    (other ? photos.get(other) : undefined)
  )
}

// Coordinates are in the 448x224 joinery grid, depth in actual world metres.
// Three atlas pixels of inset also absorb the 7 mm seam at each side of a bay.
const left = 3,
  right = 448 - left
const top = 70,
  bottom = 199
const rear = -0.98,
  back = rear - 0.025
const shell = new Joinery()
const stone: Tile = [15, 207, 134, 218]
shell.face(0, 0, 0, 448, top, 0, stone)
shell.face(0, bottom, 0, 448, 224, 0, stone)
shell.face(0, top, 0, left, bottom, 0, stone)
shell.face(right, top, 0, 448, bottom, 0, stone)
// Seal all four returns in both directions. The CPU renderer does its own
// backface cull; a DoubleSide material alone cannot stop leaks from next door.
for (const x of [left, right]) {
  shell.face(x, top, 0, x, bottom, back, stone)
  shell.face(x, top, back, x, bottom, 0, stone)
}
for (const y of [top, bottom]) {
  shell.face(left, y, 0, right, y, back, stone, true)
  shell.face(left, y, back, right, y, 0, stone, true)
}
export const casing = shell.finish()

// Pair a wide six-pane front with two staggered crops of the same room.
// The waist falls under the central mullion, never in the adjacent bay.
// Quantise cropping, not the size of the physical cutout: one small stock
// of shared, instanced meshes rather than one geometry per measured address.
const cropCache = new Map<number, T.BufferGeometry>()
export function backdrop(w: number, h: number) {
  const wide = w - 0.014 >= 10.7
  const aspect = ((right - left) * w) / 448 / (((bottom - top) * h) / 224)
  const ratio = aspect / (wide ? 5.4 : 2.7)
  const bucket = Math.max(1, Math.min(16, Math.round(8 * ratio)))
  const key = bucket + (wide ? 20 : 0)
  const cached = cropCache.get(key)
  if (cached) return cached
  const scene = new Joinery(448, 224, 1, 1)
  const U = Math.min(1, bucket / 8),
    V = Math.min(1, 8 / bucket)
  if (wide) {
    const rise = (1 - V) * 0.38
    scene.face(left, top, rear, 224, bottom, rear, [0, rise, U, rise + V])
    const crop = 0.82
    scene.face(224, top, rear, right, bottom, rear, [1 - U * crop, 1 - V * crop, 1, 1])
  } else {
    scene.face(left, top, rear, right, bottom, rear, [(1 - U) / 2, (1 - V) / 2, (1 + U) / 2, (1 + V) / 2])
  }
  const geo = scene.finish()
  cropCache.set(key, geo)
  return geo
}

// If a shared sign changes to a tenant whose photo is unavailable, only
// sample the middle of the matching illustrated stock, not the signage band.
const standby = new Joinery()
standby.face(left, top, rear, right, bottom, rear, [2, 70, 446, 199])
export const illustratedBackdrop = standby.finish()
