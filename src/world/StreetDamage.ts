import type { Decor } from './Kentron'

const key = (p: Decor) => p[0] + ':' + p[1] + ':' + p[4]
export const furnitureBreaks = (kind: number) => kind > 0 && kind < 5
/** Sparse and session-local: only props actually struck have a record. */
export class StreetDamage {
  private broken = new Map<string, Decor>()
  changed?: (x: number, z: number) => void
  isBroken = (p: Decor) => this.broken.has(key(p))
  strike = (p: Decor, force: number) => {
    if (!furnitureBreaks(p[4]) || force < (p[4] % 2 ? 6.1 : 4.35)) return false
    if (this.isBroken(p)) return true
    if (this.broken.size >= 128) return false
    this.broken.set(key(p), p)
    this.changed?.(p[0], p[1])
    return true
  }
  reset() {
    for (const p of this.broken.values()) this.changed?.(p[0], p[1])
    this.broken.clear()
  }
}
export const streetDamage = new StreetDamage()
