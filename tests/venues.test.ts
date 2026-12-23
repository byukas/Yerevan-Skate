import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import {
  categories,
  decode,
  groupDots,
  inflate,
  meters,
  osmLink,
  PlaceIndex,
  type Snapshot,
} from '../src/world/Venues'
import { start } from '../src/world/Kentron'
const raw = readFileSync(new URL('../public/places.json.gz', import.meta.url))
const json = JSON.parse(gunzipSync(raw).toString('utf8'))
const layer: Snapshot = json
const places = decode(layer)
const center = { x: 93, z: -509 }
test('Overpass snapshot uses the same map projection and preserves actual OSM identity, types and aliases', async () => {
  const map = JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8'))
  assert.match(layer.generator, /Overpass API/)
  assert.ok(Date.parse(layer.timestamp) > 0)
  assert.deepEqual(json.origin, map.origin)
  assert.deepEqual(json.scale, map.scale)
  assert.equal(places.length, json.stats.count)
  assert.equal(places.length, 3137)
  assert.equal(places.filter((p) => p.z > 1600).length, 353)
  assert.ok(
    new PlaceIndex(layer)
      .filter({ x: -372.5, z: 3170.8 }, 'art', 'Армянской железной дороги', true)
      .some((p) => p.id === 'n1459239555' && p.ref === 'r17797379' && p.number === '80'),
  )
  assert.ok(raw.length < 350000)
  assert.deepEqual(await inflate(new Uint8Array(raw)), layer)
  assert.deepEqual(await inflate(new Uint8Array(gunzipSync(raw))), layer)
  assert.equal(new Set(places.map((p) => p.id)).size, places.length)
  for (const p of places) {
    assert.ok(Math.abs(p.x) <= 1200 && p.z >= -1600 && p.z <= 3600)
    assert.ok(p.name.trim() !== '' && p.group in categories)
    assert.ok(!/[<>@]|https?:/.test(p.name + p.alias + p.address))
    assert.match(osmLink(p.id), /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/[0-9]+$/)
    if (['building', 'point'].includes(p.via)) assert.match(osmLink(p.ref), /openstreetmap\.org/)
    else assert.equal(p.ref, '')
    assert.equal(!!p.number, ['building', 'point', 'own', 'official'].includes(p.via))
    if (p.number) assert.ok(p.street)
    if (p.via === 'none') assert.equal(p.address, '')
    if (p.via === 'street') assert.equal(p.address, p.street)
  }
  for (const x of ['n', 'w', 'r']) assert.ok(places.some((p) => p.id.startsWith(x)))
  assert.throws(() => osmLink('javascript:alert(1)'))
})
test('Search front-to-back from Tamanyan; RU, HY, English and street names use actual OSM tags', () => {
  const index = new PlaceIndex(layer)
  assert.ok(
    index
      .filter(center, 'coffee', 'Богема', true)
      .some((p) => p.id === 'n988604484' && p.address === 'Северный проспект, 5'),
  )
  const august = index.filter(center, 'coffee', 'Օգոստոս', true)
  assert.ok(august.some((p) => p.name === 'Август' && p.address === 'улица Таманяна, 2'))
  assert.ok(index.filter(center, 'coffee', 'Թամանյանի', true).some((p) => p.id === 'n4107691790'))
  assert.ok(index.filter(center, 'food', 'aperitivo', true).some((p) => p.id === 'n4202506316'))
  assert.ok(index.filter(center, 'food', 'АПЕРИТИВО', true).every((p) => p.address === 'улица Таманяна, 1/3'))
  assert.ok(
    index
      .filter(center, 'art', 'Музей истории Армении', true)
      .some((p) => p.id === 'n1436858079' && p.address === 'площадь Республики, 4'),
  )
  assert.equal(index.filter(center, 'coffee', 'Богема несуществующее слово', false).length, 0)
  const nearby = index.filter(start, 'all', '', false)
  for (let i = 1; i < nearby.length; i++) assert.ok(meters(nearby[i], start) >= meters(nearby[i - 1], start))
})
test('Counts match every filter; missing numbers never masquerade as full addresses', () => {
  const ix = new PlaceIndex(layer)
  for (const k of Object.keys(categories) as (keyof typeof categories)[]) {
    const all = ix.filter(center, k, '', false)
    assert.equal(all.length, json.stats.groups[k])
    assert.ok(all.length > 0)
    assert.ok(all.every((p) => p.group === k))
    const known = ix.filter(center, k, '', true)
    assert.equal(known.length, all.filter((p) => !!p.number).length)
    assert.ok(known.every((p) => !!p.number && !!p.street))
  }
  const ad = json.stats.addresses
  const supplemental = places.filter((p) => p.via === 'official')
  assert.equal(supplemental.length, 11)
  assert.equal(
    ix.filter(center, 'all', '', true).length,
    ad.own + ad.building + ad.point + supplemental.length,
  )
})
test('Indexed crop and clustering agree with brute force; no lost points or off-screen substitutions', () => {
  const ix = new PlaceIndex(layer)
  for (const group of ['all', 'coffee', 'food', 'art'] as const) {
    for (const z of [-1360, -509, 60, 640, 1350, 1660, 2310, 3180, 3540]) {
      for (const x of [-1100, -411, 93, 980]) {
        const c = { x, z },
          w = 285,
          h = 184
        const list = ix.filter(c, group, '', false)
        const compare = list
          .filter((p) => Math.abs(p.x - c.x) <= w && Math.abs(p.z - c.z) <= h)
          .map((p) => p.id)
          .sort()
        const local = ix.crop(c, w, h)
        assert.deepEqual(local.map((p) => p.id).sort(), compare)
        const dots = groupDots(local, c, 570, 368, 1)
        assert.deepEqual(dots.flatMap((d) => d.members.map((p) => p.id)).sort(), compare)
        assert.ok(dots.every((d) => d.x >= 0 && d.x <= 570 && d.y >= 0 && d.y <= 368))
      }
    }
  }
})
test('The new map only fetches the local compressed asset; no map controls interfere with game hotkeys', () => {
  const src = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  assert.match(src('src/main.ts'), /await import\('\.\/ui\/PlacesMap'\)/)
  assert.match(src('src/main.ts'), /if \(state === 'places'\) \{\s*requestAnimationFrame\(frame\)\s*return/)
  assert.match(src('src/world/Venues.ts'), /fetch\(import\.meta\.env\.BASE_URL \+ 'places\.json\.gz'\)/)
  assert.doesNotMatch(
    src('src/ui/PlacesMap.ts') + src('src/world/Venues.ts'),
    /innerHTML|overpass-api.de|localStorage|sessionStorage/,
  )
  assert.match(src('index.html'), /Карта мест/)
})
