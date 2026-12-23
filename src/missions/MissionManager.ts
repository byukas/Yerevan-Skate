import { distance, gates, plaza, posters, subway, type Pt } from '../world/Map'
import { Physics, type Cue, type SkateEvent } from '../player/Physics'
import { finish, park, start } from '../world/Kentron'
export const quests = [
  {
    title: 'Midnight Coffee Run',
    kind: 'Доставка',
    hint: 'Таманяна → Каскад · кофе за 32 с',
    x: 89.9,
    z: -520.3,
    award: 120,
    color: '#ffb450',
  },
  {
    title: 'Subway Rail Line',
    kind: 'Линия трюков',
    hint: 'У Оперы · олли, перила и кикфлип',
    x: subway.x,
    z: park.z + 15.8,
    award: 220,
    color: '#5cfff2',
  },
  {
    title: 'Neon Gate Rush',
    kind: 'На время',
    hint: 'Северный · восемь ворот за 38 с',
    x: 49,
    z: 308,
    award: 180,
    color: '#ff67b2',
  },
  {
    title: 'Plaza Combo',
    kind: 'Серия',
    hint: 'Площадь Свободы · комбо 2 500',
    x: park.x + 4,
    z: park.z + 7,
    award: 240,
    color: '#b795ff',
  },
  {
    title: 'Poster Slap',
    kind: 'Исследование',
    hint: 'Площадь Республики · четыре тумбы',
    x: posters[0].x,
    z: posters[0].z + 6,
    award: 160,
    color: '#d2ff60',
  },
]
const beacon = { x: subway.x, z: park.z + 6 },
  exit = { x: subway.x, z: subway.end }
export type RecordBook = { wins: number; cash: number; rep: number; best: number }
const key = 'yerevan.afterdark.arcade.v2'
function load(): RecordBook {
  let n = { wins: 0, cash: 0, rep: 0, best: 0 }
  try {
    const a = JSON.parse(localStorage.getItem(key) || '{}')
    for (const k of ['wins', 'cash', 'rep', 'best'] as const)
      if (Number.isSafeInteger(a[k]) && a[k] >= 0) n[k] = Math.min(a[k], 1e9)
  } catch {}
  return n
}
export class MissionManager {
  id = -1
  stage = 0
  clock = 0
  result = 0
  mask = 0
  earned = 0
  nearest = -1
  startDelay = 0
  to: Pt | null = null
  book = load()
  onCue: (cue: Cue) => void = () => {}
  message: (s: string) => void = () => {}
  constructor(public player: Physics) {
    player.best = this.book.best
    player.notify = (e) => this.event(e)
  }
  get job() {
    return quests[this.id]
  }
  get timed() {
    return (this.id === 0 && this.stage === 1) || this.id === 2
  }
  get objective() {
    if (this.result === 1) return 'Выполнено!'
    if (this.result < 0) return 'Время вышло'
    const p = this.player
    switch (this.id) {
      case 0:
        return this.stage ? 'По Таманяна прямо к Каскаду' : 'Забери кофе у метки на Таманяна'
      case 1:
        return this.stage === 0
          ? 'Разгон W до метки, отпусти Пробел у перил'
          : this.stage === 1
            ? 'В воздухе • над перилами'
            : this.stage === 2
              ? 'Сейчас! Пробел, затем J в воздухе'
              : this.stage === 3
                ? 'Сделай кикфлип • J или Q'
                : 'Мягко приземлись'
      case 2:
        return 'Ворота ' + Math.min(8, this.stage + 1) + ' / 8 • пройди между стойками'
      case 3:
        return plaza(p)
          ? 'Одно комбо • ' + Math.min(2500, p.combo).toLocaleString('ru') + ' / 2 500'
          : 'Вернись внутрь скейт-плазы'
      case 4:
        return 'Постеры ' + this.stage + ' / 4 • приземлись на тумбу'
      default:
        return this.nearest < 0 ? 'Задания 1–5 или меню M' : 'Enter • ' + quests[this.nearest].title
    }
  }
  save() {
    try {
      localStorage.setItem(key, JSON.stringify(this.book))
    } catch {}
  }
  start(i: number, move = true) {
    this.id = i
    this.stage = this.result = this.mask = this.earned = 0
    this.nearest = -1
    this.to = null
    this.clock = i === 2 ? 38 : 0
    if (move) {
      if (i === 0) this.player.respawn(this.job.x, this.job.z, -Math.PI / 2)
      else if (i >= 0) this.player.respawn(this.job.x, this.job.z, 0)
      else this.player.respawn()
    } else this.player.clear()
    this.startDelay = 0.35
    this.target()
    this.onCue('start')
  }
  action() {
    if (this.result) {
      this.start(-1, false)
      return
    }
    if (this.id < 0 && this.nearest >= 0) {
      this.start(this.nearest)
      return
    }
    if (this.id === 0 && !this.stage && distance(this.player, quests[0]) <= 3.45) {
      this.player.respawn(start.x, start.z, start.a)
      this.stage = 1
      this.clock = 32
      this.target()
      this.onCue('bell')
      this.message('Кофе с собой • держи W')
    }
  }
  private win() {
    if (this.result) return
    this.result = 1
    this.to = null
    this.earned = this.job.award
    this.book.cash += this.earned
    this.book.rep += this.earned * 2
    this.book.wins |= 1 << this.id
    this.player.bank()
    this.book.best = Math.max(this.player.best, this.book.best)
    this.player.best = this.book.best
    this.save()
    this.onCue('win')
  }
  private target() {
    switch (this.id) {
      case 0:
        this.to = this.stage ? finish : this.job
        break
      case 1:
        this.to = this.stage < 2 ? beacon : exit
        break
      case 2:
        this.to = gates[this.stage]
        break
      case 3:
        this.to = plaza(this.player) ? null : this.job
        break
      case 4: {
        let near = Infinity
        this.to = null
        for (let k = 0; k < posters.length; k++)
          if (!(this.mask & (1 << k))) {
            const d = distance(posters[k], this.player)
            if (d < near) {
              this.to = posters[k]
              near = d
            }
          }
        break
      }
      default:
        this.to = this.nearest >= 0 ? quests[this.nearest] : null
    }
  }
  private event(e: SkateEvent) {
    this.onCue(e.type)
    if (e.type === 'bank') {
      this.book.best = this.player.best
      this.book.rep += Math.floor((e.points || 0) / 100)
      this.save()
      this.message('Серия  +' + e.points)
    }
    if (e.type === 'fall') this.message('Срыв • разгонись снова')
    if (this.result) return
    if (this.id === 1) {
      if (e.type === 'pop') this.stage = this.stage === 2 && e.rail === subway ? 3 : 1
      if (e.type === 'rail') this.stage = this.stage === 1 && e.rail === subway ? 2 : 0
      if (e.type === 'flip' && this.stage === 3) this.stage = 4
      if (e.type === 'land') {
        if (this.stage === 4) this.win()
        else if (this.stage > 0) {
          this.stage = 0
          this.message('R • ещё попытка у перил')
        }
      }
      if (e.type === 'fall') this.stage = 0
    }
    if (this.id === 3 && e.type === 'land' && plaza(this.player) && (e.points || 0) >= 2500) this.win()
    if (this.id === 4 && e.type === 'land' && this.player.y >= 0.6) {
      for (let k = 0; k < 4; k++) {
        const q = posters[k]
        if (
          !(this.mask & (1 << k)) &&
          Math.abs(q.x - this.player.x) <= 1.3 &&
          Math.abs(q.z - this.player.z) <= 2.5
        ) {
          this.mask |= 1 << k
          this.stage++
          this.onCue('bell')
          this.message('Постер • ' + this.stage + '/4')
          if (this.stage === 4) this.win()
          return
        }
      }
    }
  }
  tick(dt: number) {
    if (this.result) return
    const p = this.player
    if (this.id < 0) {
      this.nearest = -1
      for (let i = 0; i < 5; i++)
        if (distance(quests[i], p) < 3.8) {
          this.nearest = i
          break
        }
    }
    if (this.id === 3 && !plaza(p)) p.clear()
    if (this.timed) {
      if (this.startDelay > 0) this.startDelay -= dt
      else this.clock -= dt
      if (this.clock <= 0) {
        this.clock = 0
        this.result = -1
        this.to = null
        this.onCue('fall')
        return
      }
    }
    if (this.id === 0 && this.stage === 1 && distance(p, finish) < 4.1) {
      this.win()
      return
    }
    // A small heading correction catches keyboard oversteer after a player
    // has actually threaded the first pair. Missing a gate still needs a turn.
    if (
      this.id === 2 &&
      this.stage >= 2 &&
      p.speed > 3 &&
      !p.keys.left &&
      !p.keys.right &&
      Math.abs(p.steer) < 0.15
    ) {
      const g = gates[this.stage],
        dz = p.z - g.z
      if (dz > 1.8) {
        const delta = Math.atan2(g.x - p.x, dz) - p.a
        if (Math.abs(delta) < 0.59) p.a += Math.max(-0.39, Math.min(0.39, delta * 1.73)) * dt
      }
    }
    if (
      this.id === 2 &&
      Math.abs(p.x - gates[this.stage].x) < 3.3 &&
      Math.abs(p.z - gates[this.stage].z) < 2.05
    ) {
      this.stage++
      if (this.stage === 8) {
        this.win()
        return
      }
      this.onCue('bell')
    }
    this.target()
  }
}
