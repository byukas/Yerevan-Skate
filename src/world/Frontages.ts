import type { Group, Snapshot } from './Venues'
import { officialFor } from './VerifiedPlaces'
import { inflate, loadSnapshot, extendSnapshot, mergeSnapshot } from './Venues'
import { interiorOf, type Interior } from './Storefronts'

export type FrontPlan = {
  format: number
  timestamp: string
  houses: Record<string, [number, number, number, string[][]][]>
}
export type Tenant = { id: string; name: string; group: Group; tone: number; interior: Interior }
export type Bay = { blade: boolean; plates: Tenant[][] }
export type ShopIndex = Map<string, Map<string, Bay>>

// Names and IDs share one source with the map. Never infer a business from a
// palette, street name, or neighbouring building. Match the exact exterior bay.
export function buildShopIndex(data: Snapshot, plan: FrontPlan): ShopIndex {
  if (plan.format !== 1 || data.format !== 1 || plan.timestamp !== data.timestamp)
    throw Error('Несовместимые данные вывесок')
  const byId = new Map<string, Tenant>()
  for (const row of data.places) {
    const [id, , , group, kind, local, hy, ru, en] = row
    const name = officialFor(data, row)?.sign || local || hy || ru || en
    if (name) byId.set(id, { id, name, group, interior: interiorOf(kind), tone: Number(id.slice(-4)) })
  }
  const shops: ShopIndex = new Map()
  for (const [house, panels] of Object.entries(plan.houses)) {
    const indexed = new Map<string, Bay>()
    for (const [j, k, blade, slots] of panels) {
      const plates = slots
        .map((ids) => ids.map((id) => byId.get(id)).filter((v): v is Tenant => !!v))
        .filter((list) => list.length)
      if (plates.length) indexed.set(j + ':' + k, { blade: !!blade, plates })
    }
    if (indexed.size) shops.set(house, indexed)
  }
  return shops
}
export async function loadFrontages(): Promise<ShopIndex> {
  const [data, req] = await Promise.all([
    loadSnapshot(),
    fetch(import.meta.env.BASE_URL + 'frontages.json.gz'),
  ])
  if (!req.ok) throw Error('HTTP ' + req.status)
  return buildShopIndex(data, await inflate<FrontPlan>(new Uint8Array(await req.arrayBuffer())))
}
// Do not gate the centre on the outer directory. The extra names are
// downloaded once, when B is opened or a rider approaches the old edge.
let extended: Promise<void> | undefined
export function outerDirectory(shops: ShopIndex, onReady: () => void) {
  return (extended ??= (async () => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 7000)
    try {
      const read = async <T>(key: string) => {
        const r = await fetch(import.meta.env.BASE_URL + 'city/' + key + '.json.gz', {
          signal: controller.signal,
        })
        if (!r.ok) throw Error('Районный справочник недоступен')
        return inflate<T>(new Uint8Array(await r.arrayBuffer()))
      }
      const [basic, extra, plan] = await Promise.all([
        loadSnapshot(),
        read<Snapshot>('places'),
        read<FrontPlan>('frontages'),
      ])
      const catalog = mergeSnapshot(basic, extra),
        next = buildShopIndex(extra, plan)
      for (const [house, bays] of next) if (!shops.has(house)) shops.set(house, bays)
      extendSnapshot(catalog)
      onReady()
    } finally {
      clearTimeout(timeout)
    }
  })().catch(() => {
    extended = undefined
  }))
}
export function shownAt(list: Tenant[], time: number) {
  return list.length === 1 ? list[0] : list[Math.floor(time / 6 + (list[0].tone % 6) / 6) % list.length]
}
