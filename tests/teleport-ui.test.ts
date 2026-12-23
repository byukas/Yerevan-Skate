import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PlacesMap, TravelSelection, type CityActions, type TravelSpot } from '../src/ui/PlacesMap'

const target = (x: number) => ({ x, z: 10, name: 'Точка на карте' })
const snapped = (x: number): TravelSpot => ({ x: x + 7, z: 10, a: 1.5, distance: 7, street: 'улица' })
const city = (prepare: CityActions['prepare'], inside: CityActions['inside'] = () => true): CityActions => ({
  polygons: [],
  districts: [],
  inside,
  prepare,
  roads: async () => [],
  travel() {},
})
const source = readFileSync('src/ui/PlacesMap.ts', 'utf8')

test('A chosen point loads, then exposes the actual snapped street and offset', async () => {
  const selection = new TravelSelection()
  const observed: string[] = []
  await selection.select(
    city(async (x) => snapped(x)),
    target(100),
    () => observed.push(selection.request!.status),
  )
  assert.deepEqual(observed, ['loading', 'ready'])
  assert.deepEqual(selection.request?.spot, snapped(100))
  assert.equal(selection.request?.target.x, 100)
})
test('Map rejects points outside the administration boundary without requesting a spawn', async () => {
  const selection = new TravelSelection()
  await selection.select(
    city(
      async () => {
        assert.fail('An out-of-bound location should not reach prepare')
      },
      () => false,
    ),
    target(-10),
    () => {},
  )
  assert.equal(selection.request?.status, 'error')
  assert.match(selection.request!.message!, /за границей/u)
  assert.equal(selection.request?.spot, undefined)
})
test('Replaced and dismissed selections ignore out-of-order success or errors', async () => {
  const selection = new TravelSelection()
  let good!: (s: TravelSpot) => void
  let fail!: (e: Error) => void
  const pending = selection.select(
    city(
      () =>
        new Promise((resolve) => {
          good = resolve
        }),
    ),
    target(1),
    () => {},
  )
  const rejection = selection.select(
    city(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject
        }),
    ),
    target(2),
    () => {},
  )
  await selection.select(
    city(async (x) => snapped(x)),
    target(3),
    () => {},
  )
  good(snapped(1))
  fail(Error('stale error'))
  await Promise.all([pending, rejection])
  assert.equal(selection.request?.spot?.x, 10)
  const last = selection.select(
    city(
      () =>
        new Promise((resolve) => {
          good = resolve
        }),
    ),
    target(4),
    () => {},
  )
  selection.clear()
  good(snapped(4))
  await last
  assert.equal(selection.request, undefined)
})
test('A failed region load keeps the user on the map and explains the failure', async () => {
  const selection = new TravelSelection()
  await selection.select(
    city(async () => {
      throw Error('Не удалось открыть квартал.')
    }),
    target(2),
    () => {},
  )
  assert.equal(selection.request?.status, 'error')
  assert.equal(selection.request?.message, 'Не удалось открыть квартал.')
  assert.equal(selection.request?.spot, undefined)
})
test('Mission travel requires a second deliberate checkbox action; free travel is direct', () => {
  const oldDocument = globalThis.document
  const checkbox = { checked: false, focus() {} }
  Object.defineProperty(globalThis, 'document', {
    value: { getElementById: () => checkbox },
    configurable: true,
  })
  try {
    const ui = Object.create(PlacesMap.prototype)
    const traveled: TravelSpot[] = []
    Object.assign(ui, {
      open: true,
      free: false,
      confirmTravel: false,
      travelUI() {},
      city: { travel: (spot: TravelSpot) => traveled.push(spot) },
      travel: { request: { status: 'ready', spot: snapped(2) } },
    })
    ui.finishTravel()
    assert.equal(ui.confirmTravel, true)
    ui.finishTravel() // double click or repeated key cannot abandon
    assert.deepEqual(traveled, [])
    checkbox.checked = true
    ui.finishTravel()
    ui.free = true
    checkbox.checked = false
    ui.finishTravel()
    assert.deepEqual(traveled, [snapped(2), snapped(2)])
  } finally {
    if (oldDocument) Object.defineProperty(globalThis, 'document', { value: oldDocument, configurable: true })
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
test('Mouse drag, keyboard pan/zoom, and POI waypoint remain separate from travel', () => {
  assert.match(source, /!this\.drag\.moved[\s\S]{0,320}this\.choose/u)
  assert.match(source, /e\.key === 'Enter'[\s\S]{0,250}this\.setTarget\(\{/u)
  assert.match(source, /this\.setPin\(this\.marked\)/u)
  assert.match(source, /if \(!this\.open \|\| seq !== this\.roadSeq \|\| run !== this\.run\) return/u)
})
