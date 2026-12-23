import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { yandexMapsUrl } from '../src/ui/YandexLink'
import { decode } from '../src/world/Venues'

const db = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'))
const snapshots = [db('public/places.json.gz'), db('public/city/places.json.gz')]

test('Web search for each core and outer POI uses its public name, available address and own map center', () => {
  let count = 0
  for (const frame of snapshots) {
    for (const p of decode(frame)) {
      const u = new URL(yandexMapsUrl(p, frame))
      assert.equal(u.origin + u.pathname, 'https://yandex.ru/maps/')
      assert.deepEqual([...u.searchParams.keys()], ['ll', 'z', 'text'])
      assert.equal(u.searchParams.get('text'), [p.name, 'Ереван', p.address].filter(Boolean).join(', '))
      assert.equal(u.searchParams.get('z'), '16')
      const [lon, lat] = u.searchParams.get('ll')!.split(',').map(Number)
      assert.ok(Math.abs((lon - 44.514) * 85167 - p.x) < 0.06)
      assert.ok(Math.abs((40.184 - lat) * 111040 - p.z) < 0.06)
      count++
    }
  }
  assert.equal(count, 6815)
})

test('Mixed scripts and URL punctuation stay in a single text value; missing addresses are omitted', () => {
  const poi = { name: 'Սուրճ / Кофе + A&B? #25 «50%» &ll=0,0', address: '', x: 0, z: 0, search: 'not shared' }
  const url = new URL(yandexMapsUrl(poi, snapshots[0]))
  assert.deepEqual(url.searchParams.getAll('ll'), ['44.514000,40.184000'])
  assert.equal(url.searchParams.get('text'), poi.name + ', Ереван')
  assert.equal(url.hash, '')
  assert.ok(!url.href.includes('shared'))
})

test('Detail view offers a safe external link without fetching, importing or embedding the provider', () => {
  const code = readFileSync('src/ui/PlacesMap.ts', 'utf8')
  assert.match(code, /node\('a', 'Проверить в Яндекс Картах', 'atlas-check'\)/u)
  assert.match(code, /check\.href = yandexMapsUrl\(p, atlas\)/)
  assert.match(code, /check\.target = '_blank'\s+check\.rel = 'noopener noreferrer'/)
  assert.match(code, /actions\.append\(pin, link\)/)
  assert.match(code, /section\.append\(actions, check\)/)
  assert.doesNotMatch(
    readFileSync('src/ui/YandexLink.ts', 'utf8'),
    /fetch\(|XMLHttpRequest|\.open\(|navigator\.|prefetch|localStorage|document\./,
  )
  assert.doesNotMatch(readFileSync('index.html', 'utf8'), /yandex\.ru|ymaps\./)
})
