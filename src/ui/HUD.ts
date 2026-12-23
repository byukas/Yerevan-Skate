import { station } from '../world/South'
import { nearby, park, StreetTracker, withinCore } from '../world/Kentron'
import { gates, posters, distance } from '../world/Map'
import { MissionManager, quests } from '../missions/MissionManager'
import { RendererSetup } from '../scene/RendererSetup'
const cache = new Map<string, HTMLElement>()
export function el(id: string) {
  let n = cache.get(id)
  if (!n) {
    n = document.getElementById(id)!
    cache.set(id, n)
  }
  return n
}
export function label(id: string, s: string) {
  const node = el(id)
  if (node.textContent !== s) node.textContent = s
}
function money(t: number) {
  return '$' + t.toLocaleString('en-US')
}
const missionTip = [
  ['Таймер стартует после получения', 'Держись середины дороги · Shift быстрее'],
  [
    'Прыгай в движении с белой полосы',
    'Лови голубую грань',
    'A / D • баланс',
    'J / Q • кикфлип',
    'Держи курс',
  ],
  ['A / D • плавные повороты'],
  ['Пробел • J или K • повтори за 2,45 с'],
  ['Короткий олли за 4–7 м до цели'],
]
function mobileTip(id: number, stage: number) {
  if (id === 0) return stage ? 'Держи середину дороги · Разгон быстрее' : 'Таймер стартует после получения'
  if (id === 1)
    return (
      ['Олли с белой полосы', 'Лови голубую грань', 'Стик • баланс', 'Флип • кикфлип', 'Держи курс'][stage] ||
      'Держи курс'
    )
  if (id === 2) return 'Стик • направляй между стойками'
  if (id === 3) return 'Прыжок • Флип или Шовит • повтори за 2,45 с'
  return 'Короткий олли за 4–7 м до цели'
}
const count = (a: number) => quests.filter((_, i) => a & (1 << i)).length
export class HUD {
  pin?: import('../world/Venues').Place
  private until = 0
  private map = (el('map') as HTMLCanvasElement).getContext('2d')!
  private last = -1
  private position = new StreetTracker()
  private lastMap = -1
  private road = document.createElement('canvas')
  private clock = -1
  constructor(
    private m: MissionManager,
    private screen: RendererSetup,
  ) {
    this.road.width = this.road.height = 900
    m.message = (s) => this.toast(s)
  }
  toast(s: string) {
    label('alert', s)
    this.until = performance.now() + 1850
  }
  ready() {
    const b = this.m.book
    label('progress', count(b.wins) + ' / 5 заданий   •   ' + money(b.cash) + '   •   Рекорд ' + b.best)
  }
  fillMenu() {
    const b = this.m.book
    label(
      'wealth',
      count(b.wins) + '/5   •   ' + money(b.cash) + '   •   ' + b.rep + ' REP   •   Рекорд ' + b.best,
    )
    const buttons = el('quests')
    buttons.replaceChildren()
    quests.forEach((q, i) => {
      const a = document.createElement('button')
      a.style.setProperty('--tint', q.color)
      a.dataset.job = String(i)
      a.innerHTML =
        '<b>' +
        (i + 1) +
        '</b><span>' +
        q.title +
        '</span><i>' +
        (b.wins & (1 << i) ? '✓ ' : '') +
        money(q.award) +
        '</i><small>' +
        q.hint +
        '</small>'
      buttons.appendChild(a)
    })
  }
  result() {
    const m = this.m
    el('result').innerHTML =
      '<h2>' +
      (m.result > 0 ? 'Выполнено!' : 'Время вышло') +
      '</h2><strong>' +
      m.job.title +
      '</strong><p>' +
      (m.result > 0
        ? '+' + money(m.earned) + '   •   +' + m.earned * 2 + ' REP<br>' + count(m.book.wins) + ' / 5 заданий'
        : 'R • новый заезд с начала') +
      '</p><div class="row"><button data-op="again">Повторить</button><button class="primary" data-op="choices">Задания</button></div><div class="row"><button data-op="ride">Кататься дальше • Enter</button></div>'
  }
  update(
    t: number,
    visible: boolean,
    orbit: boolean,
    drive = false,
    touch = false,
    car = false,
    reverse = false,
    damage = 0,
  ) {
    if (t - this.last < 48) return
    this.last = t
    el('game').toggleAttribute('data-free', this.m.id < 0 && !orbit)
    const m = this.m,
      p = m.player,
      screen = this.screen
    if (!el('meter').hidden && t - this.clock > 380) {
      this.clock = t
      label(
        'meter',
        screen.backend +
          '  ·  ' +
          screen.dimensions +
          '\n' +
          screen.fps +
          ' FPS  ·  p95 ' +
          screen.ms95 +
          ' мс\n' +
          screen.draws +
          (screen.backend === 'WebGL 2' ? ' вызовов' : ' граней') +
          screen.cost,
      )
    }
    if (!visible && !m.result) return
    label('chapter', orbit ? 'Диорама' : car ? 'За рулём' : m.job ? m.job.title : 'Свободное катание')
    const onSouth = m.id < 0 && !this.pin && p.z > 1500 && withinCore(p.x, p.z)
    const toStation = onSouth ? Math.round(distance(p, station)) : 0
    const goal = onSouth
      ? toStation < 135
        ? 'Вокзал • 0 в центр'
        : 'Вокзал · ' + toStation + ' м по прямой • 7 к площади'
      : m.id < 0 && !this.pin && !withinCore(p.x, p.z)
        ? 'B • выбрать точку на карте    0 • в центр'
        : m.objective
    label(
      'goal',
      orbit
        ? 'Вращай мышью • колесо для зума'
        : car
          ? 'Свободная поездка по Еревану'
          : touch && m.id < 0 && m.nearest >= 0
            ? quests[m.nearest].title
            : touch && m.id < 0 && m.nearest < 0 && !onSouth
              ? 'Выбрать задание в меню паузы'
              : goal,
    )
    const dist = m.to ? Math.round(distance(m.to, p)) : 0
    const tip = missionTip[m.id]
    let hint = orbit
      ? 'C • вернуться на скейт'
      : m.id < 0
        ? touch
          ? 'Стик • курс    Прыжок • отпусти'
          : drive
            ? 'Мышь • курс    W • по взгляду'
            : 'Держи ЛКМ • курс    B • карта    H • помощь'
        : touch
          ? mobileTip(m.id, m.stage)
          : tip[m.stage] || tip[0]
    if (car && !orbit)
      hint = touch ? 'Руль слева • педали справа' : 'W • газ    S • тормоз / задний ход    A D • руль'
    if (!car && m.to && dist > 2 && !orbit) hint = dist + ' м • ' + hint
    label('hint', hint)
    label('time', m.timed && !m.result ? Math.ceil(m.clock) + ' с' : '')
    el('time').style.color = m.clock < 8 ? '#ff708b' : ''
    label('speed', String(Math.round(p.speed * 3.6)))
    label('gear', car ? (damage >= 1 ? '×' : reverse ? 'R' : 'D') : '')
    const condition = el('condition')
    condition.hidden = !car || orbit
    if (!condition.hidden) {
      const health = Math.max(0, Math.floor((1 - damage) * 100 + 0.001))
      const percent = String(health)
      label('carPercent', percent + '%')
      condition.setAttribute('aria-valuenow', percent)
      condition.classList.toggle('damaged', health <= 38)
    }
    label('score', p.score.toLocaleString('ru'))
    label('combo', p.chain ? p.combo + ' ×' + p.mult.toFixed(1) : '')
    label(
      'trick',
      p.rail
        ? '50–50 • ' + (p.slide * p.speed).toFixed(1) + ' м'
        : p.flip === 1
          ? 'Kickflip'
          : p.flip === 2
            ? 'Pop Shuvit'
            : p.skid
              ? 'Powerslide'
              : p.chain
                ? p.last
                : '',
    )
    const bal = el('balance')
    bal.hidden = !p.rail
    if (p.rail) {
      bal.querySelector('small')!.textContent = touch ? 'БАЛАНС • СТИК' : 'БАЛАНС • A / D'
      bal.querySelector('i')!.style.left = 50 + p.balance * 50 + '%'
    }
    el('charge').querySelector('i')!.style.width =
      (p.charge || (p.ground && p.chain && p.grace / 2.45) || 0) * 100 + '%'
    const action = el('action')
    const take = m.id === 0 && !m.stage && distance(p, quests[0]) < 3.45
    action.hidden = car || !((take || m.nearest >= 0) && !m.result && !orbit)
    if (!action.hidden)
      label(
        'action',
        take
          ? touch
            ? 'Забрать кофе'
            : 'Забрать кофе • Enter'
          : touch
            ? 'Начать задание'
            : 'Начать • Enter',
      )
    if (t > this.until) {
      let text = ''
      if (m.id === 1 && m.stage === 0)
        text =
          p.z - park.z < 9
            ? 'R • снова к перилам'
            : p.z - park.z < 13.65 && p.z - park.z > 10
              ? 'Олли сейчас!'
              : ''
      if (m.id === 4 && m.to && p.ground && dist > 3 && dist < 8) text = 'Олли на тумбу!'
      if (p.rail) text = touch ? 'Прыжок • выход   Флип • кикфлип' : 'Пробел • выход   J • кикфлип'
      label('alert', text)
    }
    label(
      'legend',
      car
        ? 'Пробел • ручной тормоз    E • выйти\nB • карта    M • пауза'
        : m.id < 0
          ? (drive ? 'W • по взгляду   S • тормоз   A D • поворот' : 'W S • разгон, тормоз   A D • поворот') +
            '\nПробел • олли   J K • трюки   Shift • рывок'
          : 'R • заново   0 • выйти   M • задания\nПробел • олли   J K • трюки   Shift • рывок',
    )
    if (t - this.lastMap > 76) {
      this.lastMap = t
      this.paint()
      const location = this.position.track(p.x, p.z)
      label('street', location.name)
      label('area', location.area)
      const target = el('pinTarget')
      target.hidden = !this.pin || m.id >= 0
      if (this.pin && !target.hidden)
        label('pinTarget', Math.round(distance(this.pin, p)) + ' м · ' + this.pin.name)
    }
  }
  private cx = Infinity
  private cz = Infinity
  // Reuse a tight map crop until its margins are exhausted, including on rotation.
  private streets(x: number, z: number) {
    this.cx = x
    this.cz = z
    const c = this.road.getContext('2d')!
    c.setTransform(3, 0, 0, 3, 450 - x * 3, 450 - z * 3)
    c.fillStyle = '#0c1426'
    c.fillRect(x - 155, z - 155, 310, 310)
    const seen = new Set<string>()
    c.lineCap = 'round'
    nearby(x, z, 162, (q) => {
      for (const a of q.strips) {
        c.strokeStyle = a.w > 2.99 ? '#465572' : '#263751'
        c.lineWidth = Math.max(1, a.w)
        c.beginPath()
        c.moveTo(...a.a)
        c.lineTo(...a.b)
        c.stroke()
      }
      c.fillStyle = '#23324b'
      c.strokeStyle = '#485879'
      c.lineWidth = 0.26
      for (const b of q.walls) {
        if (seen.has(b.id)) continue
        seen.add(b.id)
        c.beginPath()
        for (const loop of b.rings) {
          c.moveTo(...loop[0])
          for (const xy of loop) c.lineTo(...xy)
          c.closePath()
        }
        c.fill('evenodd')
        c.stroke()
      }
    })
    c.fillStyle = '#1b4651'
    c.fillRect(park.x - 17, park.z - 17, 34, 34)
    c.fillStyle = '#418d8e'
    for (const d of [-14, 14]) c.fillRect(park.x - 7.5, park.z + d - 2.5, 15, 5)
  }
  private paint() {
    const m = this.m,
      p = m.player,
      c = this.map
    const scale = m.id === 2 ? 2.67 : 3.62
    c.clearRect(0, 0, 404, 404)
    c.fillStyle = '#0c1426'
    c.fillRect(0, 0, 404, 404)
    c.save()
    c.translate(202, 202)
    c.rotate(-p.a)
    c.scale(scale, scale)
    if (Math.abs(p.x - this.cx) > 34 || Math.abs(p.z - this.cz) > 34) this.streets(p.x, p.z)
    c.drawImage(this.road, this.cx - 150 - p.x, this.cz - 150 - p.z, 300, 300)
    c.restore()
    c.save()
    c.translate(202, 202)
    const u = Math.cos(p.a),
      v = Math.sin(p.a)
    const mark = (x: number, z: number, color: string, l: string, primary = false) => {
      const dx = x - p.x,
        dz = z - p.z,
        d = Math.hypot(dx, dz),
        k = Math.min(scale, 175 / Math.max(0.01, d)),
        a = k * (u * dx + v * dz),
        b = k * (u * dz - v * dx)
      if (primary) {
        c.strokeStyle = '#d5ff76'
        c.lineWidth = 3
        c.setLineDash([8, 8])
        c.beginPath()
        c.moveTo(0, 0)
        c.lineTo(a, b)
        c.stroke()
        c.setLineDash([])
      }
      c.beginPath()
      c.arc(a, b, l ? 17 : 11, 0, Math.PI * 2)
      c.fillStyle = color
      c.strokeStyle = '#0b1427'
      c.lineWidth = 4
      c.fill()
      c.stroke()
      if (l) {
        c.fillStyle = '#0a1021'
        c.font = '900 23px Arial'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(l, a, b + 1)
      }
    }
    if (m.id < 0) {
      if (p.z > 1500 && !this.pin && withinCore(p.x, p.z)) mark(station.x, station.z, '#ffca73', '7')
      for (let j = 0; j < 5; j++) {
        const q = quests[j]
        if (!withinCore(p.x, p.z) && distance(q, p) > 250) continue
        mark(q.x, q.z, q.color, m.book.wins & (1 << j) ? '✓' : String(j + 1))
      }
      if (this.pin) mark(this.pin.x, this.pin.z, '#d3fc52', '●')
    } else {
      if (m.id === 2)
        for (let j = 7; j > m.stage; j--)
          if (distance(gates[j], p) * scale < 180) mark(gates[j].x, gates[j].z, '#ee69c4', '')
      if (m.id === 4)
        for (let j = 0; j < 4; j++) if (!(m.mask & (1 << j))) mark(posters[j].x, posters[j].z, '#ff65b9', '')
      if (m.to) mark(m.to.x, m.to.z, '#d6ff54', '', true)
    }
    c.fillStyle = 'white'
    c.strokeStyle = '#141d35'
    c.lineWidth = 5
    c.beginPath()
    c.moveTo(0, -22)
    c.lineTo(15, 15)
    c.lineTo(0, 10)
    c.lineTo(-15, 15)
    c.closePath()
    c.fill()
    c.stroke()
    c.restore()
  }
}
