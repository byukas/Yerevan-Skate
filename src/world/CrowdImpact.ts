import { parkDistance } from '../player/CarDrive'
import type { Citizen, Vehicle } from './Kentron'

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, n: number) => {
  const t = Math.max(0, Math.min(1, (n - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
export const recoverAfter = 2.85
type Free = (x: number, z: number) => boolean
export type PedestrianHit = {
  at: number
  x: number
  z: number
  dx: number
  dz: number
  angle: number
  weight: number
  stumble?: boolean
  side?: number
}
export type CrowdContact = { strength: number; side: number; relative: number }

/** Short stylized tumble, brief pause and stand-up. No persistent injury. */
export function updateTumble(c: Citizen, t: number) {
  const h = c.hit
  if (!h) {
    c.fall = 0
    c.gait = 1
    return
  }
  const age = t - h.at
  if (age >= recoverAfter || age < -0.08) {
    c.hit = undefined
    c.fall = 0
    c.gait = 1
    return
  }
  const slide = smooth(0, h.stumble ? 0.32 : 0.46, age)
  const back = h.stumble ? smooth(0.56, 1.36, age) : smooth(1.85, recoverAfter, age)
  c.gait = h.stumble ? 0.27 + 0.73 * back : back
  c.x = mix(h.x + h.dx * slide, c.x, back)
  c.z = mix(h.z + h.dz * slide, c.z, back)
  c.angle += Math.atan2(Math.sin(h.angle - c.angle), Math.cos(h.angle - c.angle)) * (1 - back)
  c.fall = h.stumble
    ? smooth(0, 0.14, age) * (1 - smooth(0.25, 0.71, age)) * (0.18 + h.weight * 0.34)
    : smooth(0, 0.38, age) * (1 - smooth(1.04, 2.12, age)) * (0.72 + 0.28 * h.weight)
}

/** Fixed 120Hz sweep (at most 23cm of car movement), with current car pose.
 * Leaping over a pedestrian does not register a board hit. */
export function bumpCrowd(
  people: readonly Citizen[],
  t: number,
  oldX: number,
  oldZ: number,
  x: number,
  z: number,
  y: number,
  speed: number,
  free: Free,
  car?: Vehicle,
  result?: CrowdContact,
) {
  if (result) result.strength = result.side = result.relative = 0
  if (speed < (car ? 2.65 : 2.25) || (!car && y > 0.62)) return 0
  const dx = x - oldX,
    dz = z - oldZ,
    motion = dx * dx + dz * dz
  if (motion < 0.000025) return 0
  const distance = Math.sqrt(motion)
  const ux = dx / distance,
    uz = dz / distance
  let n = 0
  for (const c of people) {
    if (!c.live || c.hit || Math.abs(c.x - x) > 3.35 || Math.abs(c.z - z) > 3.35) continue
    const q = Math.max(0, Math.min(1, ((c.x - oldX) * dx + (c.z - oldZ) * dz) / motion))
    const ox = c.x - oldX - q * dx,
      oz = c.z - oldZ - q * dz
    if (car ? parkDistance(car, c.x, c.z) > 0.28 : ox * ox + oz * oz > 0.54 ** 2) continue
    const rx = (c.x - x) * ux + (c.z - z) * uz
    const side = ux * (c.z - z) - uz * (c.x - x),
      sign = Math.sign(side) || 1
    if (car && rx < -0.72) continue
    // Faster collision along the relative direction is stronger; clipping an
    // elbow at the side of the board or bumper transfers less momentum.
    const pedForward = -(Math.sin(c.angle) * ux + Math.cos(c.angle) * uz) * (c.pace ?? 0)
    const ratio = Math.abs(side) / (car ? 1.48 : 0.55)
    const incidence = 0.32 + 0.68 * Math.sqrt(Math.max(0, 1 - ratio * ratio))
    const relative = Math.max(0, speed - pedForward) * incidence
    if (relative < (car ? 1.55 : 1.45)) continue
    const weight = Math.min(1, relative / (car ? 13.8 : 10.5))
    const stumble = relative < (car ? 4.9 : 4.35)
    const az = Math.atan2(dx, -dz)
    const r = (stumble ? 0.23 : 0.46) + weight * (stumble ? 0.38 : 0.88)
    let u = Math.sin(az + sign * 0.9) * r,
      v = -Math.cos(az + sign * 0.9) * r
    for (let j = 0; j < 3; j++) {
      if (free(c.x + u, c.z + v)) break
      u *= 0.4
      v *= 0.4
    }
    if (!free(c.x + u, c.z + v)) u = v = 0
    c.hit = {
      at: t,
      x: c.x,
      z: c.z,
      dx: u,
      dz: v,
      angle: stumble ? c.angle : -az + Math.PI,
      weight,
      stumble,
      side: sign,
    }
    if (result && result.strength < weight) {
      result.strength = weight
      result.side = sign
      result.relative = relative
    }
    n++
  }
  return n
}
