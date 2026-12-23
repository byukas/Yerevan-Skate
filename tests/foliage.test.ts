import test from 'node:test'
import assert from 'node:assert/strict'
import { crossedCards } from '../src/world/StreetArt'

test('Foliage uses one compact two-axis mesh, with a visible side in every camera direction', () => {
  const mesh = crossedCards()
  const pos = mesh.getAttribute('position')
  const uv = mesh.getAttribute('uv')
  const normals = mesh.getAttribute('normal')
  assert.equal(pos.count, 16)
  assert.equal(mesh.index?.count, 24)
  assert.equal(uv.count, pos.count)
  for (const n of [...pos.array, ...uv.array, ...normals.array]) assert.ok(Number.isFinite(n))
  for (let j = 0; j < 360; j += 5) {
    const dx = Math.cos((j * Math.PI) / 180),
      dz = Math.sin((j * Math.PI) / 180)
    let extent = -1
    for (let i = 0; i < normals.count; i += 4)
      extent = Math.max(extent, dx * normals.getX(i) + dz * normals.getZ(i))
    assert.ok(extent > 0.706)
  }
  mesh.dispose()
})
