import { initMap, park, start, finish, blocked, atlas, surfaceY, streetAt } from '../src/world/Kentron'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Physics } from '../src/player/Physics'
import { MissionManager } from '../src/missions/MissionManager'
import { cars, gates, traffic } from '../src/world/Map'
initMap(JSON.parse(readFileSync(new URL('../public/kentron.json', import.meta.url), 'utf8')))
function ride(job: number) {
  let t = 0
  const p = new Physics(),
    m = new MissionManager(p),
    k = p.keys
  m.start(job)
  function run(s: number, predicate?: () => boolean) {
    for (let j = 0; j < s * 120; j++) {
      if (m.result || predicate?.()) return
      t += 1 / 120
      traffic(t, p.x, p.z)
      p.tick(1 / 120)
      m.tick(1 / 120)
    }
  }
  function jump(c = 0.03) {
    k.pressed = true
    k.jump = true
    run(c)
    k.jump = false
    k.pop = true
    run(0.01)
  }
  return { run, p, m, k, jump }
}
test('Delivery: explicit pickup, Tamanyan to Cascade, timer failure, retry and replay', () => {
  const { run, p, m, k } = ride(0)
  run(34)
  assert.equal(m.stage, 0)
  m.action()
  run(34)
  assert.equal(m.result, -1)
  m.start(0)
  m.action()
  k.push = true
  run(25)
  assert.equal(m.result, 1)
  assert.equal(m.book.cash, 120)
  assert.ok(Math.hypot(p.x - finish.x, p.z - finish.z) < 4.1)
  m.action()
  assert.equal(m.id, -1)
  m.start(0)
  assert.equal(m.stage, 0)
})
test('Subway: Ollie to rail to kickflip out. No credit for mere arrival', () => {
  const { run, p, m, k, jump } = ride(1)
  k.push = true
  run(0.94)
  jump(0.08)
  run(1.2, () => !!p.rail)
  assert.equal(p.rail?.id, 'subway')
  run(0.32)
  jump()
  k.trick = 1
  run(1.4)
  assert.equal(m.result, 1)
  assert.equal(m.book.wins, 2)
})
test('Slalom: 8 ordered neon gates with traffic, not a straight-line auto pass', () => {
  const { run, p, m, k } = ride(2)
  k.push = true
  for (let n = 0; n < 4700 && !m.result; n++) {
    const w = gates[m.stage],
      h = Math.atan2(w.x - p.x, Math.max(3, p.z - w.z)) - p.a - p.steer * 0.13
    k.left = h < -0.067
    k.right = h > 0.067
    run(0.008)
  }
  console.log('rush', m.stage, m.clock, p.x, p.z)
  assert.equal(m.result, 1)
  m.start(2)
  k.push = true
  run(45)
  assert.equal(m.result, -1)
})
test('Combo scores after landing, 2.45s bank and plaza boundaries', () => {
  const { run, p, m, k, jump } = ride(3)
  for (const f of [1, 2, 1]) {
    jump(0.1)
    k.trick = f
    run(1.06)
  }
  assert.equal(m.result, 1)
  assert.ok(p.best >= 2500 && p.score >= 2500)
  m.start(3)
  jump()
  k.trick = 1
  run(4)
  assert.ok(p.score > 0 && p.combo === 0)
  jump()
  k.trick = 1
  run(0.9)
  p.z = park.z + 20
  run(0.02)
  assert.equal(p.combo, 0)
})
test('Posters require four actual elevated landings, distinct tags', () => {
  const { run, p, m, k, jump } = ride(4)
  k.push = true
  for (let i = 0; i < 4; i++) {
    const z = m.to!.z
    run(18, () => p.z < z + (i === 0 ? 4.25 : 6.85))
    jump(0.09)
    run(1.4, () => m.stage > i)
    console.log('poster', i, m.stage, p.x, p.y, p.z, p.speed)
    assert.equal(m.stage, i + 1)
  }
  assert.equal(m.result, 1)
})
test('Charge, fast push, controlled powerslide, bail, free skate', () => {
  function height(n: number) {
    const { run, p, jump } = ride(-1)
    jump(n)
    run(0.35)
    return p.y
  }
  assert.ok(height(0.55) > height(0.045) + 0.7)
  const { run, p, k } = ride(-1)
  k.fast = true
  run(2)
  assert.ok(p.speed > 14)
  k.stop = true
  run(0.1)
  assert.ok(p.skid)
  k.stop = k.fast = false
  assert.ok(cars.some((c) => c.mph > 0))
  p.respawn(start.x, start.z, 0)
  k.left = true
  run(0.4)
  assert.ok(p.a < 0)
})

test('A missed poster can be recovered from a full stop without a restart', () => {
  const { run, p, m, k } = ride(4)
  k.push = true
  run(2.2)
  assert.ok(p.speed < 1 && m.stage === 0)
  k.jump = k.pressed = true
  run(0.36)
  k.jump = false
  k.pop = true
  run(1.03)
  assert.equal(m.stage, 1)
})
test('Entering a beacon, pause-safe retry and saved wallet persistence', () => {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) || null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
  })
  try {
    const { run, p, m, k } = ride(-1)
    p.respawn(89.9, -520.3)
    run(0.1)
    assert.equal(m.nearest, 0)
    m.action()
    assert.equal(m.id, 0)
    m.action()
    k.push = true
    run(24)
    const loaded = ride(-1)
    assert.equal(loaded.m.book.wins, 1)
    assert.equal(loaded.m.book.cash, 120)
    assert.equal(loaded.m.book.rep, 240)
    loaded.m.start(0)
    loaded.run(10)
    assert.equal(loaded.m.book.cash, 120)
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
test('Subway balance lost or wrong exit trick does not win the quest', () => {
  const { run, p, m, k, jump } = ride(1)
  k.push = true
  run(0.94)
  jump(0.08)
  run(1.2, () => !!p.rail)
  k.right = true
  run(1.2)
  assert.equal(m.result, 0)
  assert.equal(p.rail, null)
  m.start(1)
  k.push = true
  run(0.94)
  jump(0.08)
  run(1.2, () => !!p.rail)
  jump()
  k.trick = 2
  run(1.3)
  assert.equal(m.result, 0)
})
test('Calibration: dual inputs and no progress for an out-of-sequence gate', () => {
  const { run, m, p, k } = ride(2)
  p.respawn(gates[2].x, gates[2].z)
  run(0.1)
  assert.equal(m.stage, 0)
  m.start(-1)
  k.left = true
  k.right = true
  run(0.22)
  assert.equal(p.a, start.a)
})
