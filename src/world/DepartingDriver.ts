import type { Citizen, Vehicle } from './Kentron'
import type { Pt } from './Map'

export const transferTime = 0.86
const releaseAt = 0.15
const walkAt = 0.61
const darkAt = 7.1
const actor: Citizen = { x: 0, z: 0, angle: 0, live: false, gait: 0 }
export const departingDriver = actor
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const ease = (v: number) => {
  const k = Math.max(0, Math.min(1, v))
  return k * k * (3 - 2 * k)
}
let age = 0
let held: Vehicle | undefined
let fromX = 0,
  fromZ = 0,
  doorX = 0,
  doorZ = 0,
  toX = 0,
  toZ = 0,
  walkHeading = 0
export function clearDriverExit() {
  if (held) held.doorOpen = held.doorSide = 0
  held = undefined
  actor.live = false
  actor.gait = actor.fall = 0
  age = 0
}
export function startDriverExit(car: Vehicle, side: number, step: Pt, away: Pt) {
  clearDriverExit()
  held = car
  car.doorSide = side
  fromX = car.x + (step.x - car.x) * 0.38
  fromZ = car.z + (step.z - car.z) * 0.38
  doorX = step.x
  doorZ = step.z
  toX = away.x
  toZ = away.z
  walkHeading = Math.atan2(doorX - toX, doorZ - toZ)
  actor.x = fromX
  actor.z = fromZ
  actor.hit = undefined
}
export function tickDriverExit(dt: number) {
  if (!held) return
  age += dt
  if (age > darkAt) return clearDriverExit()
  held.doorOpen = ease(age / 0.3) * (1 - ease((age - 0.56) / 0.3))
  actor.live = age >= releaseAt
  if (age < walkAt) {
    const u = ease((age - releaseAt) / (walkAt - releaseAt))
    actor.x = lerp(fromX, doorX, u)
    actor.z = lerp(fromZ, doorZ, u)
    actor.angle = walkHeading
    actor.fall = (1 - u) * 0.3
    actor.gait = 0.74
  } else {
    const u = ease((age - walkAt) / 2.4)
    actor.x = lerp(doorX, toX, u)
    actor.z = lerp(doorZ, toZ, u)
    actor.angle = walkHeading
    actor.fall = 0
    actor.gait = age < 3.02 ? 1.46 : 0.07
  }
}
