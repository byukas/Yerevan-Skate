import * as T from 'three'
import type { Interior } from './Storefronts'

// A shop is a cutout, not a decal in front of a solid wall. Dimensions in the
// first two axes follow the shared 448x224 atlas; depths are in world metres.
// Draw calls are still batched by material and shape, never by shop or shelf.
export type Tile = [number, number, number, number]
export class Joinery {
  private points: number[] = []
  private coords: number[] = []
  private indices: number[] = []
  constructor(
    private width = 448,
    private height = 224,
    private tw = width,
    private th = height,
  ) {}
  face(x: number, y: number, z: number, X: number, Y: number, Z: number, tile: Tile, horizontal = false) {
    const [u, v, U, V] = tile,
      i = this.points.length / 3
    const a = x / this.width - 0.5,
      b = 0.5 - y / this.height,
      A = X / this.width - 0.5,
      B = 0.5 - Y / this.height
    // Starts at top left. Vertical edges can run across the width or into
    // the room; horizontal boards rise towards the glazing when pitched.
    this.points.push(a, b, z, a, B, horizontal ? Z : z, A, B, Z, A, b, horizontal ? z : Z)
    this.coords.push(
      u / this.tw,
      1 - v / this.th,
      u / this.tw,
      1 - V / this.th,
      U / this.tw,
      1 - V / this.th,
      U / this.tw,
      1 - v / this.th,
    )
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  finish() {
    if (this.points.length > 192 * 3) throw Error('Split joinery into smaller primitives')
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.points, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.coords, 2))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    g.userData.outside = true
    return g
  }
}

export function fitting(kind: Interior) {
  switch (kind) {
    case 'produce':
    case 'grocery':
      return 'stand'
    case 'coffee':
    case 'patisserie':
    case 'bakery':
    case 'gelato':
    case 'counter':
      return 'case'
    case 'clothing':
      return 'rack'
    case 'restaurant':
      return 'dining'
    case 'art':
    case 'neutral':
    case 'salon':
    case 'reception':
    case 'flowers':
      return 'salon'
    default:
      return 'shelves'
  }
}
type Layout = ReturnType<typeof fitting>
const rooms = new Map<string, T.BufferGeometry>()
const base: Tile = [4, 201, 143, 223],
  wood: Tile = [8, 206, 139, 221],
  edge: Tile = [10, 199.5, 122, 204.5],
  metal: Tile = [150, 206, 153, 220]
function fit(mode: Layout, wide: boolean, far: boolean) {
  const room = new Joinery(wide ? 896 : 448, 224, 448, 224)
  for (let n = 0; n <= (wide ? 1 : 0); n++) {
    const u = 448 * n
    const panel = (x: number, y: number, X: number, Y: number, z: number, tile: Tile) =>
      room.face(u + x, y, z, u + X, Y, z, tile)
    const board = (x: number, X: number, y: number, z: number, Z: number, tile: Tile) =>
      room.face(u + x, y, z, u + X, y, Z, tile, true)
    const side = (x: number, y: number, Y: number, z: number, Z: number, tile: Tile) =>
      room.face(u + x, y, z, u + x, Y, Z, tile)
    if (far) {
      panel(0, 0, 448, 70, 0, wood)
      panel(0, 70, 448, 199, 0, [0, 70, 448, 199])
      panel(0, 199, 448, 224, 0, base)
      continue
    }
    // Continuous casing, protected sills and a clear entrance on the right.
    panel(0, 0, 448, 68, 0, wood)
    panel(0, 68, 448, 70, 0, edge)
    panel(0, 199, 448, 224, 0, [156, 199, 285, 223])
    for (const x of [0, 147, 296, 441]) panel(x, 69, x + 7, 199, -0.014, [0, 72, 7, 198])
    panel(383, 70, 389, 199, -0.024, metal)
    panel(392, 135, 395, 157, 0.005, [200, 199, 245, 201])
    // The same room has an aisle and illuminated returns to both sides.
    // The exposed shelf ends are visible when riding past at an angle.
    const rear = -1.92
    panel(0, 68, 448, 200, rear, [0, 68, 448, 200])
    if (!n) side(0, 68, 199, 0, rear, [6, 69, 130, 198])
    if (!wide || n) side(448, 68, 199, rear, 0, [306, 69, 395, 198])
    board(0, 448, 69, 0, rear, [7, 211, 142, 222])
    board(0, 448, 199, rear, 0, [302, 206, 440, 220])
    if (mode === 'case') panel(14, 121, 339, 176, -0.24, [390, 3, 445, 61])
    if (mode === 'shelves') panel(14, 121, 339, 123, -0.24, edge)
    if (mode === 'dining') {
      for (const x of [71, 180, 286]) {
        board(x - 39, x + 39, 161, -1.17, -0.37, [203, 206, 237, 220])
        panel(x - 39, 161, x + 39, 164, -0.36, edge)
        panel(x - 4, 164, x + 4, 199, -0.74, metal)
      }
      panel(15, 104, 353, 161, -0.76, [4, 1, 382, 61])
      continue
    }
    if (mode === 'rack' || mode === 'salon') {
      const y = mode === 'rack' ? 95 : 124
      panel(21, y, 339, 189, -0.75, [4, 1, 382, 61])
      panel(17, 189, 342, 199, -0.31, base)
      board(17, 342, 189, -1.16, -0.31, edge)
      if (mode === 'rack') {
        panel(19, y - 1, 342, y + 1, -0.75, edge)
        for (const x of [20, 339]) panel(x, y, x + 2, 189, -0.73, metal)
      }
    } else {
      const stand = mode === 'stand'
      const back = stand ? -1.07 : -0.79,
        top = stand ? 148 : 151,
        low = 176
      // Two plinths with distinct front, top and exposed end faces. The cutout
      // goods sit *on* the plinths, behind the lip, not on the front glass.
      panel(14, low, 339, 199, -0.22, base)
      board(14, 339, low, -0.77, -0.22, wood)
      side(339, low, 199, -0.22, -1.35, wood)
      panel(14, top, 339, low, stand ? -0.79 : -0.64, [155, 202, 287, 221])
      board(14, 339, top, -1.36, stand ? -0.79 : -0.64, wood)
      side(339, top, low, stand ? -0.79 : -0.64, -1.36, wood)
      panel(15, top - (mode === 'shelves' ? 36 : 28), 338, top, back, [5, 1, 383, 30])
      panel(15, low - 23, 338, low, -0.39, [5, 32, 383, 61])
      panel(14, top, 339, top + 2, stand ? -0.78 : -0.63, edge)
      panel(14, low, 339, low + 2, -0.21, edge)
    }
  }
  const g = room.finish()
  if (!far) g.userData.distant = fit(mode, wide, true)
  return g
}
export function shopRoom(kind: Interior, wide: boolean) {
  const mode = fitting(kind),
    key = mode + Number(wide)
  let g = rooms.get(key)
  if (!g) {
    g = fit(mode, wide, false)
    rooms.set(key, g)
  }
  return g
}
