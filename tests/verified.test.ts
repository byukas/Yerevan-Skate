import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { type Snapshot, PlaceIndex, decode, mergeSnapshot } from '../src/world/Venues'
import { buildShopIndex } from '../src/world/Frontages'
import { officialFor } from '../src/world/VerifiedPlaces'
const load = (file: string) =>
  JSON.parse(gunzipSync(readFileSync(new URL('../public/' + file + '.json.gz', import.meta.url))).toString())
const core: Snapshot = load('places')
const outer: Snapshot = load('city/places')
const full = mergeSnapshot(core, outer)
const expected: [string, string, string, string][] = [
  ['n1957113285', 'проспект Месропа Маштоца, 39/12', 'www.kochar.am', 'w217850623'],
  ['n10797057898', 'улица Туманяна, 35Г', 'lancoworking.am', 'w412858072'],
  ['n628209322', 'проспект Саят-Нова, 4', 'armpuppet.am', 'w217655331'],
  ['n6544241286', 'Северный проспект, 10/5', 'www.sorriso.am', ''],
  ['n12134277270', 'улица Павстоса Бузанда, 15', 'www.wyndhamhotels.com', 'r20424609'],
  ['r2983284', 'улица Арама, 1', 'www.gallery.am', 'r2983284'],
  ['n1437249373', 'улица Арама, 1', 'www.gatmuseum.am', 'r2983284'],
  ['n4430774289', 'улица Вазгена Саргсяна, 26/1', 'yerevanplace.com', 'w31663180'],
  ['n9634089054', 'проспект Месропа Маштоца, 20/1', 'www.bork.am', 'w532546018'],
  ['n11382149740', 'улица Павстоса Бузанда, 1/3', 'accea.info', 'w1062617366'],
  ['w1289266159', 'проспект Азатутян, 2/2', 'www.radissonhotels.com', ''],
  ['r15586629', 'шоссе Цицернакаберд, 8/8', 'www.genocide-museum.am', 'r15586629'],
]

test('Only the reviewed first-party facts supplement empty addresses; OSM and IDs are unchanged', () => {
  const original = structuredClone(full)
  const rows = decode(full)
  assert.deepEqual(full, original)
  assert.equal(rows.filter((p) => p.via === 'official').length, 12)
  for (const [id, address, host] of expected) {
    const row = full.places.find((r) => r[0] === id)!
    const place = rows.find((p) => p.id === id)!
    assert.equal(place.via, 'official')
    assert.equal(place.address, address)
    assert.equal(row[11], 'none')
    assert.equal(row[10], '')
    assert.deepEqual([place.x, place.z, place.group, place.kind], row.slice(1, 5))
    const url = new URL(place.officialURL!)
    assert.equal(url.protocol, 'https:')
    assert.equal(url.host, host)
    const changed = structuredClone(row)
    changed[1] += 0.1
    assert.equal(officialFor(full, changed), undefined)
    const renamed = structuredClone(row)
    renamed[5] = 'Different operator'
    assert.equal(officialFor(full, renamed), undefined)
    assert.equal(officialFor({ ...full, timestamp: 'other' }, row), undefined)
    const addressed = structuredClone(row)
    addressed[10] = '12'
    addressed[11] = 'own'
    assert.equal(officialFor(full, addressed), undefined)
  }
})

test('A branch never borrows its neighbour’s plaque. Exact host and old-name searches still work.', () => {
  const placed = new Map<string, [string, string]>()
  for (const [s, file] of [
    [core, 'frontages'],
    [outer, 'city/frontages'],
  ] as const) {
    for (const [host, bays] of buildShopIndex(s, load(file))) {
      for (const b of bays.values()) for (const p of b.plates.flat()) placed.set(p.id, [host, p.name])
    }
  }
  for (const [id, , , host] of expected) assert.equal(placed.get(id)?.[0] ?? '', host)
  assert.deepEqual(placed.get('n10797057898'), ['w412858072', 'LAN'])
  assert.deepEqual(placed.get('n9634089054'), ['w532546018', 'BORK'])
  assert.deepEqual(placed.get('r2983284'), ['r2983284', 'Հայաստանի ազգային պատկերասրահ'])
  const lookup = new PlaceIndex(full)
  for (const q of ['Letters and Numbers', 'LAN 35Г', 'LAN 35G', 'LAN Թումանյան']) {
    assert.ok(
      lookup.filter({ x: 0, z: 0 }, 'coffee', q, true).some((p) => p.id === 'n10797057898'),
      q,
    )
  }
  const a = lookup.all.find((p) => p.id === 'n6544202687')!
  assert.equal(a.via, 'building')
  assert.equal(a.address, 'улица Таманяна, 2Ա')
  assert.equal(a.officialURL, undefined)
  assert.equal(lookup.all.find((p) => p.id === 'n10948732297')?.via, 'none')
})
