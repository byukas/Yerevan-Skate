// Shared offline snapshot. Only the map builds a searchable index. Same local
// metre projection as the 3D scene. One 100 m bucket for a point, no duplicates.
import { officialFor } from './VerifiedPlaces'
export const categories = {
  coffee: [
    'Кафе',
    '#ffbd6c',
    'M3 7h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5ZM17 8h2a3 3 0 1 1 0 6h-2M7 2v2M12 2v2M3 22h15',
  ],
  food: ['Еда', '#ff876f', 'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 21V3c-4 1-5 6-5 11h5'],
  bar: ['Бары', '#f69dde', 'M3 4h18l-9 10ZM12 14v6M7 21h10M7 8h10'],
  shop: ['Магазины', '#65e7d1', 'M4 8h16l1 13H3ZM8 10V6a4 4 0 0 1 8 0v4'],
  art: ['Досуг', '#b29aff', 'M2 8 12 3l10 5ZM5 11v7M12 11v7M19 11v7M2 21h20'],
  service: [
    'Услуги',
    '#85caff',
    'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 12h8M12 8v8',
  ],
  work: ['Офисы', '#c5cfdf', 'M5 21V3h14v18M3 21h18M9 7h1m4 0h1M9 11h1m4 0h1M11 21v-5h2v5'],
  stay: ['Отели', '#f2dc81', 'M2 5v15m0-5h20v5m0-5v-4a3 3 0 0 0-3-3h-6v7M7 12a2 2 0 1 0 0-4 2 2 0 1 0 0 4'],
} as const
export type Group = keyof typeof categories
export type Category = Group | 'all'
export type Coords = { x: number; z: number }
type Via = 'own' | 'point' | 'building' | 'street' | 'none'
type Row = [
  string,
  number,
  number,
  Group,
  string,
  string,
  string,
  string,
  string,
  number,
  string,
  Via,
  string,
]
export type Snapshot = {
  format: number
  timestamp: string
  generator: string
  source: string
  streets: [string, string][]
  places: Row[]
}
export type Place = Coords & {
  id: string
  group: Group
  kind: string
  name: string
  alias: string
  street: string
  local: string
  number: string
  address: string
  via: Via | 'official'
  officialURL?: string
  ref: string
  search: string
}
export const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
export const meters = (p: Coords, q: Coords) => Math.hypot(p.x - q.x, p.z - q.z)
export const distanceLabel = (d: number) =>
  d > 999 ? (d / 1000).toFixed(1).replace('.', ',') + ' км' : Math.round(d) + ' м'
export function osmLink(oid: string) {
  if (!/^[nwr][1-9]\d+$/.test(oid)) throw new Error('Неверный номер объекта')
  const t = oid[0] === 'n' ? 'node' : oid[0] === 'w' ? 'way' : 'relation'
  return 'https://www.openstreetmap.org/' + t + '/' + oid.slice(1)
}
export const originLabel = {
  official: 'Адрес с официального сайта',
  own: 'Адрес заведения в OSM',
  building: 'Адрес здания в OSM',
  point: 'Адресная точка здания в OSM',
  street: 'Номер дома не указан в OSM',
  none: 'Полный адрес в OSM не указан',
}
export function decode(s: Snapshot): Place[] {
  if (s.format !== 1 || !s.places.length) throw new Error('Карта мест недоступна')
  return s.places.map((row): Place => {
    const [id, x, z, group, kind, base, hy, ru, en, index, osmNumber, via, ref] = row
    const [osmLocal, streetRu] = s.streets[index]
    const update = officialFor(s, row)
    const name = update?.name || ru || base || hy || en
    const local = update?.local || osmLocal
    const street = update?.street || streetRu || local
    const number = update?.number || osmNumber
    const alias = [...new Set([hy, base, en, ru])]
      .filter((n) => n && normalize(n) !== normalize(name))
      .slice(0, 2)
      .join(' · ')
    const address = number ? street + ', ' + number : street
    const search = normalize(
      [
        base,
        ru,
        hy,
        en,
        local,
        street,
        number,
        kind,
        categories[group][0],
        update?.name,
        update?.sign,
        update?.extra,
      ].join(' '),
    )
    const item: Place = {
      id,
      x,
      z,
      group,
      kind,
      name,
      alias,
      street,
      local,
      number,
      address,
      via,
      ref,
      search,
    }
    if (update) {
      item.via = 'official'
      item.officialURL = update.url
    }
    return item
  })
}
// The original catalog and its street dictionary are never rewritten in
// place. A later independent ODbL catalog can use the same street numbers
// for completely different streets, so rebase the actual foreign keys.
export function mergeSnapshot(a: Snapshot, b: Snapshot): Snapshot {
  if (a.timestamp !== b.timestamp || a.format !== b.format) throw Error('Несовместимые справочники')
  const seen = new Set(a.places.map((p) => p[0])),
    offset = a.streets.length
  const places = a.places.slice()
  for (const row of b.places) {
    if (seen.has(row[0])) continue
    const copy: Row = [...row]
    if (!b.streets[copy[9]]) throw Error('Улица не найдена в справочнике')
    copy[9] += offset
    places.push(copy)
    seen.add(copy[0])
  }
  return { ...a, streets: a.streets.concat(b.streets), places }
}
export function extendSnapshot(data: Snapshot) {
  snapshot = Promise.resolve(data)
}
let snapshot: Promise<Snapshot> | undefined
export function loadSnapshot() {
  return (snapshot ??= fetchPlaces().catch((err) => {
    snapshot = undefined
    throw err
  }))
}
async function fetchPlaces(): Promise<Snapshot> {
  const response = await fetch(import.meta.env.BASE_URL + 'places.json.gz')
  if (!response.ok) throw Error('HTTP ' + response.status)
  // Some static hosts add Content-Encoding:gzip for .gz and browsers then
  // decompress before fetch returns. Detect the signature for both hosting modes.
  return inflate(new Uint8Array(await response.arrayBuffer()))
}
export async function inflate<T = Snapshot>(bytes: Uint8Array<ArrayBuffer>): Promise<T> {
  const blob = new Blob([bytes])
  const text =
    bytes[0] === 31 && bytes[1] === 139
      ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : await blob.text()
  return JSON.parse(text)
}
const bucket = (x: number, z: number) => x + 4096 * z
export class PlaceIndex {
  private cells = new Map<number, Place[]>()
  private eligible = new Set<Place>()
  readonly all: Place[]
  constructor(public data: Snapshot) {
    this.all = decode(data)
    for (const p of this.all) {
      const i = bucket(Math.floor(p.x / 100), Math.floor(p.z / 100))
      if (!this.cells.has(i)) this.cells.set(i, [])
      this.cells.get(i)!.push(p)
    }
    this.eligible = new Set(this.all)
  }
  // Global search/sort is event-driven. Panning the map never reruns it.
  filter(center: Coords, category: Category, term: string, full: boolean) {
    const words = normalize(term).split(' ').filter(Boolean)
    const list = this.all.filter(
      (p) =>
        (category === 'all' || p.group === category) &&
        (!full || !!p.number) &&
        words.every((w) => p.search.includes(w)),
    )
    this.eligible = new Set(list)
    return list.sort((a, b) => meters(a, center) - meters(b, center) || a.id.localeCompare(b.id))
  }
  crop(center: Coords, w: number, h: number) {
    const out: Place[] = []
    for (let a = Math.floor((center.x - w) / 100); a <= Math.floor((center.x + w) / 100); a++)
      for (let b = Math.floor((center.z - h) / 100); b <= Math.floor((center.z + h) / 100); b++) {
        const cell = this.cells.get(bucket(a, b))
        if (cell)
          for (const p of cell)
            if (this.eligible.has(p) && Math.abs(p.x - center.x) <= w && Math.abs(p.z - center.z) <= h)
              out.push(p)
      }
    return out
  }
}
type Dot = { x: number; y: number; members: Place[] }
export function groupDots(rows: Place[], center: Coords, w: number, h: number, zoom: number) {
  const cells = new Map<number, Dot[]>(),
    dots: Dot[] = []
  const step = zoom < 0.42 ? 48 : zoom < 1.55 ? 41 : 34
  const bucket = (i: number, j: number) => i + 4096 * j
  for (const p of rows) {
    const x = (p.x - center.x) * zoom + w / 2,
      y = (p.z - center.z) * zoom + h / 2
    const i = Math.floor(x / step),
      j = Math.floor(y / step)
    let closest: Dot | undefined
    let best = step ** 2
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++) {
        const cell = cells.get(bucket(a, b))
        if (!cell) continue
        for (const item of cell) {
          const d = (x - item.x) ** 2 + (y - item.y) ** 2
          if (d < best) {
            closest = item
            best = d
          }
        }
      }
    if (closest) closest.members.push(p)
    else {
      const dot = { x, y, members: [p] },
        k = bucket(i, j)
      dots.push(dot)
      if (!cells.has(k)) cells.set(k, [])
      cells.get(k)!.push(dot)
    }
  }
  return dots
}
