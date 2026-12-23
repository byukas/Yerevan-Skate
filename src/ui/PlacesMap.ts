import { station, avenueWays } from '../world/South'
import { atlas, extent, nearby, streetAt, type Road } from '../world/Kentron'
import {
  categories,
  distanceLabel,
  groupDots,
  loadSnapshot,
  meters,
  osmLink,
  originLabel,
  PlaceIndex,
  type Category,
  type Coords,
  type Group,
  type Place,
} from '../world/Venues'
import { officialReview } from '../world/VerifiedPlaces'
import { el, label } from './HUD'
import { yandexMapsUrl } from './YandexLink'

const get = (id: string) => el(id) as HTMLInputElement
const groups = Object.keys(categories) as Group[]
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high))
function icon(g: Group) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  path.setAttribute('d', categories[g][2])
  svg.append(path)
  return svg
}
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, style = '') {
  const n = document.createElement(tag)
  n.textContent = text
  if (style) n.className = style
  return n
}
type Aim = Coords & { a: number }
export type TravelSpot = Coords & { a: number; distance: number; street: string }
export interface CityActions {
  polygons: [number, number][][][]
  districts: { x: number; z: number; name: string }[]
  inside: (x: number, z: number) => boolean
  roads: (x: number, z: number, halfWidth: number, halfHeight: number, zoom: number) => Promise<Road[]>
  prepare: (x: number, z: number) => Promise<TravelSpot>
  travel: (spot: TravelSpot) => void
}
type Selection = Coords & { name: string }
type Request = {
  target: Selection
  status: 'loading' | 'ready' | 'error'
  message?: string
  spot?: TravelSpot
}

// A prior request may finish after a new map click or after the dialog closes.
export class TravelSelection {
  private version = 0
  request?: Request
  clear() {
    this.version++
    this.request = undefined
  }
  async select(city: CityActions, target: Selection, changed: () => void) {
    const version = ++this.version
    this.request = { target, status: 'loading' }
    changed()
    try {
      if (!city.inside(target.x, target.z)) throw Error('Эта точка за границей игровой карты.')
      const spot = await city.prepare(target.x, target.z)
      if (version !== this.version) return
      this.request = { target, spot, status: 'ready' }
    } catch (error) {
      if (version !== this.version) return
      this.request = {
        target,
        status: 'error',
        message: error instanceof Error ? error.message : 'Не удалось найти место для переноса.',
      }
    }
    changed()
  }
}

export class PlacesMap {
  private canvas = el('atlasCanvas') as HTMLCanvasElement
  private c = this.canvas.getContext('2d', { alpha: false })!
  private icons = new Map(groups.map((g) => [g, new Path2D(categories[g][2])]))
  private observer = new ResizeObserver(() => this.schedule())
  private loader?: Promise<PlaceIndex>
  private index?: PlaceIndex
  private player!: Aim
  private selected?: Place
  private marked?: Place
  private setPin!: (p?: Place) => void
  private free = true
  private city?: CityActions
  private travel = new TravelSelection()
  private confirmTravel = false
  private mapRoads?: Road[]
  private roadKey = ''
  private roadSeq = 0
  private roadTimer?: ReturnType<typeof setTimeout>
  private choices = new Map<Category, HTMLButtonElement>()
  private filter: Category = 'all'
  private zoom = 2.3
  private center = { x: 0, z: 0 }
  private matches: Place[] = []
  private focusList?: Place[]
  private dots: ReturnType<typeof groupDots> = []
  private drag?: { id: number; x: number; y: number; cx: number; cz: number; moved: boolean }
  private w = 1
  private h = 1
  private frame = 0
  private run = 0
  private page = 0
  private open = false

  constructor() {
    const names: Category[] = ['all', ...groups]
    const host = el('atlasGroups')
    for (const g of names) {
      const item = node('button', '')
      if (g !== 'all') {
        item.style.setProperty('--kind', categories[g][1])
        item.append(icon(g))
      }
      item.append(document.createTextNode(g === 'all' ? 'Все' : categories[g][0]))
      item.onclick = () => {
        this.filter = g
        this.search()
      }
      this.choices.set(g, item)
      host.append(item)
    }
    get('atlasQuery').oninput = () => this.search()
    get('atlasComplete').onchange = () => this.search()
    el('atlasReset').onclick = () => {
      this.reset()
      this.home()
      this.search()
    }
    el('atlasLocate').onclick = () => {
      this.home()
      this.clearTravel()
      this.focusList = undefined
      this.selected = undefined
      this.list()
      this.schedule()
    }
    el('atlasFit').onclick = () => {
      this.reset()
      this.search()
      this.zoom = this.overview()
      this.move((extent.left + extent.right) / 2, (extent.north + extent.south) / 2)
    }
    el('atlasSouth').onclick = () => {
      this.reset()
      this.search()
      this.zoom = 1.35
      this.move(station.x + 71, station.z)
    }
    el('atlasTravel').onclick = () => this.finishTravel()
    get('atlasTravelConfirm').onchange = () => this.travelUI()
    el('atlasTravelCancel').onclick = () => {
      this.clearTravel()
      this.canvas.focus()
    }
    el('atlasPlus').onclick = () => this.scale(1.55)
    el('atlasMinus').onclick = () => this.scale(1 / 1.55)
    const c = this.canvas
    c.onwheel = (ev) => {
      ev.preventDefault()
      this.scale(Math.exp(clamp(-ev.deltaY * 0.002, -0.74, 0.74)), ev.offsetX, ev.offsetY)
    }
    c.onkeydown = (e) => {
      const map: Record<string, number[]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }
      const d = map[e.key]
      if (d) {
        e.preventDefault()
        this.move(this.center.x + (d[0] * 85) / this.zoom, this.center.z + (d[1] * 85) / this.zoom)
      }
      if (e.key === '+' || e.key === '=' || e.key === '-') {
        e.preventDefault()
        this.scale(e.key === '-' ? 1 / 1.5 : 1.5)
      }
      if (e.key === 'Enter' && this.city && !e.repeat) {
        e.preventDefault()
        this.selected = undefined
        this.focusList = undefined
        this.list()
        this.setTarget({ ...this.center, name: 'Точка на карте' })
      }
    }
    c.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return
      c.setPointerCapture(e.pointerId)
      this.drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        cx: this.center.x,
        cz: this.center.z,
        moved: false,
      }
    }
    c.onpointermove = (e) => {
      const d = this.drag
      if (d && d.id === e.pointerId) {
        const dx = d.x - e.clientX,
          dy = d.y - e.clientY
        if (d.moved || Math.hypot(dx, dy) > 5) {
          d.moved = true
          this.move(d.cx + dx / this.zoom, d.cz + dy / this.zoom)
        }
      } else c.style.cursor = this.hit(e.offsetX, e.offsetY) ? 'pointer' : this.city ? 'crosshair' : 'grab'
    }
    c.onpointerup = (e) => {
      if (this.drag?.id !== e.pointerId) return
      // Pointer capture may retarget events; use coordinates relative to the canvas.
      const rect = c.getBoundingClientRect()
      if (
        !this.drag.moved &&
        Math.hypot(e.clientX - this.drag.x, e.clientY - this.drag.y) <= 5 &&
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      )
        this.choose(e.clientX - rect.left, e.clientY - rect.top)
      this.drag = undefined
    }
    c.onpointercancel = c.onlostpointercapture = () => {
      this.drag = undefined
    }
  }
  async show(
    p: Aim,
    marked: Place | undefined,
    setPin: (p?: Place) => void,
    free: boolean,
    city?: CityActions,
  ) {
    const r = ++this.run
    this.open = true
    this.free = free
    this.city = city
    const select = el('atlasDistrict') as HTMLSelectElement
    select.hidden = !city?.districts.length
    select.replaceChildren(new Option('Выбрать район', ''))
    const options = city?.districts.slice().sort((a, b) => a.name.localeCompare(b.name, 'ru')) ?? []
    for (const [key, point] of options.entries()) select.add(new Option(point.name, String(key)))
    select.onchange = () => {
      if (select.value === '') return
      const district = options[Number(select.value)]
      select.value = ''
      if (!district) return
      this.reset()
      this.zoom = 1.35
      this.move(district.x, district.z)
      this.search()
      this.setTarget({ ...district, name: 'Район · ' + district.name })
    }
    label('atlasScope', city ? 'Весь Ереван' : 'Кентрон → вокзал')
    this.player = { x: p.x, z: p.z, a: p.a }
    this.marked = marked
    this.setPin = setPin
    this.reset()
    this.home()
    label('atlasStreet', 'Скейтер · ' + streetAt(p.x, p.z))
    label('atlasCount', 'Открываем карту…')
    this.observer.observe(this.canvas)
    this.schedule()
    try {
      this.loader ??= loadSnapshot().then((s) => new PlaceIndex(s))
      this.index = await this.loader
    } catch (error) {
      this.loader = undefined
      throw error
    }
    if (r !== this.run || !this.open) return
    const date = this.index.data.timestamp.slice(0, 10).split('-').reverse().join('.')
    label('atlasDate', 'Снимок OSM · ' + date)
    this.search()
    if (marked && !this.travel.request) this.select(marked, false)
  }
  hide() {
    this.run++
    this.open = false
    this.drag = undefined
    this.clearTravel()
    this.roadSeq++
    clearTimeout(this.roadTimer)
    this.roadKey = ''
    this.mapRoads = undefined
    this.observer.disconnect()
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.canvas.width = 1
    this.canvas.height = 1
    this.dots = []
    this.matches = []
    this.focusList = undefined
    el('atlasList').replaceChildren()
    el('placeDetails').hidden = true
  }
  private reset() {
    this.clearTravel()
    get('atlasQuery').value = ''
    get('atlasComplete').checked = false
    this.filter = 'all'
    this.focusList = undefined
    this.selected = undefined
    this.choices.forEach((button, k) => button.setAttribute('aria-pressed', String(k === 'all')))
  }
  private home() {
    this.zoom = 2.3
    this.move(this.player.x, this.player.z)
  }
  private overview() {
    return Math.max(
      0.003,
      Math.min(
        0.24,
        (this.w - 48) / (extent.right - extent.left),
        (this.h - 54) / (extent.south - extent.north),
      ),
    )
  }
  private move(x: number, z: number) {
    this.center = { x: clamp(x, extent.left, extent.right), z: clamp(z, extent.north, extent.south) }
    this.schedule()
  }
  private scale(change: number, x = this.w / 2, y = this.h / 2) {
    const z = this.zoom
    this.zoom = clamp(z * change, this.overview(), 10)
    const shift = 1 / z - 1 / this.zoom
    this.move(this.center.x + (x - this.w / 2) * shift, this.center.z + (y - this.h / 2) * shift)
  }
  private search() {
    if (!this.index) return
    this.clearTravel()
    this.selected = undefined
    this.focusList = undefined
    this.choices.forEach((button, k) => button.setAttribute('aria-pressed', String(this.filter === k)))
    const query = get('atlasQuery').value.trim()
    this.matches = this.index.filter(this.player, this.filter, query, get('atlasComplete').checked)
    // A text search that found only off-screen entries goes to the nearest hit.
    if (
      query &&
      this.matches.length &&
      !this.index.crop(this.center, (this.w * 0.42) / this.zoom, (this.h * 0.38) / this.zoom).length
    ) {
      const q = this.matches[0]
      this.move(q.x, q.z)
    }
    this.list()
    this.schedule()
  }
  private list() {
    const rows = this.focusList || this.matches
    label(
      'atlasCount',
      this.focusList ? 'В этой точке: ' + rows.length : 'По расстоянию · ' + rows.length.toLocaleString('ru'),
    )
    this.details()
    const list = el('atlasList')
    list.replaceChildren()
    list.scrollTop = 0
    this.page = 0
    if (!rows.length)
      list.append(node('p', 'Мест не найдено. Проверь название, улицу или сбрось фильтры.', 'atlas-empty'))
    else this.more()
  }
  private more() {
    const rows = this.focusList || this.matches,
      list = el('atlasList')
    for (const p of rows.slice(this.page, this.page + 24)) {
      const b = node('button', '', 'atlas-entry')
      b.dataset.id = p.id
      b.setAttribute('aria-pressed', String(this.selected === p))
      b.style.setProperty('--kind', categories[p.group][1])
      const text = node('span', '')
      text.append(node('strong', p.name), node('small', p.kind + (p.address ? ' · ' + p.address : '')))
      b.append(icon(p.group), text, node('span', distanceLabel(meters(this.player, p)), 'atlas-dist'))
      b.onclick = () => this.select(p)
      list.append(b)
    }
    this.page += 24
    if (rows.length > this.page) {
      const load = node('button', 'Ещё места', 'atlas-more')
      load.onclick = () => {
        load.remove()
        this.more()
      }
      list.append(load)
    }
  }
  private select(p: Place, travel = true) {
    this.selected = p
    this.zoom = Math.max(3.65, this.zoom)
    this.move(p.x, p.z)
    for (const entry of el('atlasList').querySelectorAll<HTMLElement>('[data-id]'))
      entry.setAttribute('aria-pressed', String(entry.dataset.id === p.id))
    this.details()
    if (travel && this.city) this.setTarget({ x: p.x, z: p.z, name: p.name })
  }
  private details() {
    const p = this.selected,
      section = el('placeDetails')
    section.hidden = !p
    section.replaceChildren()
    if (!p) return
    section.style.setProperty('--kind', categories[p.group][1])
    const close = node('button', '×', 'atlas-dismiss')
    close.setAttribute('aria-label', 'Закрыть карточку')
    close.onclick = () => {
      this.selected = undefined
      this.focusList = undefined
      this.clearTravel()
      this.list()
      this.schedule()
    }
    const meta = node('div', '', 'atlas-meta')
    meta.append(
      icon(p.group),
      document.createTextNode(p.kind + ' · ' + distanceLabel(meters(this.player, p))),
    )
    section.append(close, meta, node('h3', p.name))
    if (p.alias) section.append(node('div', p.alias, 'atlas-alias'))
    if (p.address) section.append(node('div', p.address, 'atlas-address'))
    if (p.street !== p.local && p.local)
      section.append(node('div', p.local + (p.number ? ' ' + p.number : ''), 'atlas-local'))
    const source = node('div', '', 'atlas-via')
    if (p.officialURL) {
      const reference = node('a', originLabel.official + ' ↗')
      reference.href = p.officialURL
      reference.target = '_blank'
      reference.rel = 'noopener noreferrer'
      reference.style.color = 'inherit'
      source.append(reference, document.createTextNode(' · ' + officialReview))
    } else source.textContent = originLabel[p.via]
    section.append(source)
    const actions = node('div', '', 'atlas-pick')
    const pin = node('button', this.marked === p ? 'Убрать метку' : 'Поставить метку')
    pin.onclick = () => {
      this.marked = this.marked === p ? undefined : p
      this.setPin(this.marked)
      this.details()
      this.schedule()
    }
    const link = node('a', 'В OSM')
    link.href = osmLink(p.id)
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    actions.append(pin, link)
    const check = node('a', 'Проверить в Яндекс Картах', 'atlas-check')
    check.href = yandexMapsUrl(p, atlas)
    check.target = '_blank'
    check.rel = 'noopener noreferrer'
    check.title = 'Поиск по названию и адресу в новой вкладке'
    section.append(actions, check)
    if (this.marked === p)
      section.append(
        node('small', this.free ? 'Метка на мини-карте · Esc назад' : 'Метка появится в свободной игре'),
      )
    section.scrollTop = 0
  }
  private hit(x: number, y: number) {
    let best = 21,
      hit
    for (const dot of this.dots) {
      const val = Math.hypot(dot.x - x, dot.y - y)
      if (val < best) {
        best = val
        hit = dot
      }
    }
    return hit
  }
  private choose(x: number, y: number) {
    const hit = this.hit(x, y)
    if (!hit) {
      this.selected = undefined
      this.focusList = undefined
      this.list()
      if (this.city)
        this.setTarget({
          x: this.center.x + (x - this.w / 2) / this.zoom,
          z: this.center.z + (y - this.h / 2) / this.zoom,
          name: 'Точка на карте',
        })
      this.schedule()
      return
    }
    const rows = hit.members
    if (rows.length === 1) {
      if (this.focusList) {
        this.focusList = undefined
        this.list()
      }
      this.select(rows[0])
      return
    }
    this.selected = undefined
    this.clearTravel()
    this.focusList = rows.slice().sort((a, b) => meters(this.player, a) - meters(this.player, b))
    this.list()
    this.zoom = Math.min(10, this.zoom * 1.9)
    const sum = rows.reduce((acc, p) => ({ x: acc.x + p.x, z: acc.z + p.z }), { x: 0, z: 0 })
    this.move(sum.x / rows.length, sum.z / rows.length)
  }
  private clearTravel() {
    this.confirmTravel = false
    get('atlasTravelConfirm').checked = false
    this.travel.clear()
    this.travelUI()
    this.schedule()
  }
  private setTarget(target: Selection) {
    if (!this.city) return
    this.confirmTravel = false
    get('atlasTravelConfirm').checked = false
    void this.travel.select(this.city, target, () => {
      this.travelUI()
      this.schedule()
    })
  }
  private travelUI() {
    const card = el('atlasTravelPanel')
    const req = this.travel.request
    card.hidden = !this.open || !this.city || !req
    if (!req) return
    label('atlasTravelName', req.target.name)
    const status = this.confirmTravel
      ? 'Текущая попытка завершится. Выполненные задания и сохранения не изменятся.'
      : req.status === 'loading'
        ? 'Ищем безопасное место для старта…'
        : req.status === 'error'
          ? req.message!
          : (req.spot!.street || 'Ближайший проезд') +
            (Math.round(req.spot!.distance) > 0
              ? ' · ' + Math.round(req.spot!.distance) + ' м от отметки'
              : '')
    label('atlasTravelStatus', status)
    const button = el('atlasTravel') as HTMLButtonElement
    el('atlasTravelConfirmGroup').hidden = !this.confirmTravel
    button.disabled = req.status !== 'ready' || (this.confirmTravel && !get('atlasTravelConfirm').checked)
    label('atlasTravel', this.confirmTravel ? 'Завершить попытку и перенестись' : 'Перенестись сюда')
    label('atlasTravelCancel', 'Отмена')
  }
  private finishTravel() {
    const req = this.travel.request
    if (!this.city || !this.open || req?.status !== 'ready' || !req.spot) return
    if (!this.free && !this.confirmTravel) {
      this.confirmTravel = true
      this.travelUI()
      get('atlasTravelConfirm').focus()
      return
    }
    if (!this.free && !get('atlasTravelConfirm').checked) return
    this.city.travel(req.spot)
  }
  private requestRoads(x: number, z: number, w: number, h: number, zoom: number) {
    const city = this.city
    if (!city) return
    const key = [x, z, w, h, zoom].join('/')
    if (this.roadKey === key) return
    this.roadKey = key
    const seq = ++this.roadSeq
    clearTimeout(this.roadTimer)
    this.roadTimer = setTimeout(() => {
      const run = this.run
      city
        .roads(x, z, w, h, zoom)
        .then((roads) => {
          if (!this.open || seq !== this.roadSeq || run !== this.run) return
          this.mapRoads = roads
          this.schedule()
        })
        .catch(() => {
          // Local streets remain visible if the overview request fails.
        })
    }, 80)
  }
  private schedule() {
    if (!this.open || this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.draw()
    })
  }
  private draw() {
    const c = this.c,
      canvas = this.canvas,
      k = this.zoom
    const w = (this.w = canvas.clientWidth),
      h = (this.h = canvas.clientHeight)
    if (w < 2 || h < 2) return
    const d = Math.min(2, devicePixelRatio || 1)
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d)
      canvas.height = Math.round(h * d)
    }
    const { x, z } = this.center
    const sx = (a: number) => w / 2 + (a - x) * k,
      sy = (b: number) => h / 2 + (b - z) * k
    c.setTransform(d, 0, 0, d, 0, 0)
    c.fillStyle = '#09101d'
    c.fillRect(0, 0, w, h)
    c.save()
    c.beginPath()
    const polygons = this.city?.polygons
    if (polygons?.length) {
      for (const polygon of polygons)
        for (const ring of polygon) {
          if (ring.length < 3) continue
          c.moveTo(sx(ring[0][0]), sy(ring[0][1]))
          for (const [u, v] of ring) c.lineTo(sx(u), sy(v))
          c.closePath()
        }
    } else {
      c.rect(
        sx(extent.left),
        sy(extent.north),
        (extent.right - extent.left) * k,
        (extent.south - extent.north) * k,
      )
    }
    c.clip('evenodd')
    c.fillStyle = '#101d30'
    c.fillRect(0, 0, w, h)
    const lines = new Map<string, { x: number; y: number; a: number; score: number }>()
    const widths = [new Path2D(), new Path2D(), new Path2D(), new Path2D()]
    const bounds = { x: (w * 0.5) / k, z: (h * 0.5) / k }
    this.requestRoads(x, z, bounds.x, bounds.z, k)
    const mapRoad = (a: number, b: number, u: number, v: number, width: number, name: string) => {
      if (
        Math.max(a, u) < x - bounds.x - 16 ||
        Math.min(a, u) > x + bounds.x + 16 ||
        Math.max(b, v) < z - bounds.z - 16 ||
        Math.min(b, v) > z + bounds.z + 16
      )
        return
      const pen = widths[width < 3.5 ? 0 : width < 7 ? 1 : width < 10.5 ? 2 : 3]
      pen.moveTo(sx(a), sy(b))
      pen.lineTo(sx(u), sy(v))
      if (name && width >= 4 && k > 0.68) {
        const X = sx((a + u) / 2),
          Y = sy((b + v) / 2)
        if (X < 54 || Y < 28 || X > w - 54 || Y > h - 16) return
        const score = Math.hypot(X - w / 2, Y - h / 2)
        if (score >= (lines.get(name)?.score ?? Infinity)) return
        let angle = Math.atan2(v - b, u - a)
        if (angle > Math.PI / 2) angle -= Math.PI
        if (angle < -Math.PI / 2) angle += Math.PI
        lines.set(name, { x: X, y: Y, a: angle, score })
      }
    }
    if (k > 0.81) {
      const seen = new Set<string>()
      c.fillStyle = '#21344d'
      c.strokeStyle = '#344961'
      c.lineWidth = 0.8
      nearby(x, z, Math.max(bounds.x, bounds.z) + 16, (cell) => {
        for (const b of cell.walls) {
          if (
            seen.has(b.id) ||
            Math.abs(b.x - x) > bounds.x + b.w * 0.5 ||
            Math.abs(b.z - z) > bounds.z + b.d * 0.5
          )
            continue
          seen.add(b.id)
          c.beginPath()
          for (const ring of b.rings) {
            c.moveTo(sx(ring[0][0]), sy(ring[0][1]))
            for (const [u, v] of ring) c.lineTo(sx(u), sy(v))
            c.closePath()
          }
          c.fill('evenodd')
          c.stroke()
        }
        if (!this.mapRoads) for (const s of cell.strips) mapRoad(s.a[0], s.a[1], s.b[0], s.b[1], s.w, s.name)
        if (k > 1.5) {
          c.fillStyle = '#194444'
          for (const p of cell.trees) {
            c.beginPath()
            c.arc(sx(p[0]), sy(p[1]), Math.min(10, k * 1.45), 0, 7)
            c.fill()
          }
          c.fillStyle = '#21344d'
        }
      })
    }
    if (this.mapRoads || k <= 0.81) {
      for (const [, kind, width, path, name] of this.mapRoads ?? atlas.roads) {
        if (kind === 'bus_stop' || (k < 0.81 && width < 3.2) || (k < 0.32 && width < 6)) continue
        for (let i = 1; i < path.length; i++)
          mapRoad(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1], width, name)
      }
    }
    c.lineCap = 'round'
    for (let i = 0; i < 4; i++) {
      c.lineWidth = Math.max(1, [1.5, 4.4, 7.5, 11.8][i] * k)
      c.strokeStyle = ['#263c54', '#304660', '#3a526e', '#435d79'][i]
      c.stroke(widths[i])
    }
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    if (k < 1.6 && z + bounds.z > 650) {
      c.save()
      c.strokeStyle = '#ecab59'
      c.lineWidth = 2.2
      c.beginPath()
      for (const [id, , , path] of atlas.roads) {
        if (!avenueWays.has(id)) continue
        c.moveTo(sx(path[0][0]), sy(path[0][1]))
        for (let i = 1; i < path.length; i++) c.lineTo(sx(path[i][0]), sy(path[i][1]))
      }
      c.stroke()
      c.restore()
    }
    c.font = '600 14px Arial'
    c.fillStyle = '#dfeaff'
    c.strokeStyle = '#192b42'
    c.lineWidth = 3
    c.lineJoin = 'round'
    const used: Coords[] = []
    for (const [name, mark] of [...lines].sort((a, b) => a[1].score - b[1].score)) {
      if (used.some((p) => Math.hypot(mark.x - p.x, mark.y - p.z) < 140)) continue
      used.push({ x: mark.x, z: mark.y })
      c.save()
      c.translate(mark.x, mark.y)
      c.rotate(mark.a)
      c.strokeText(name, 0, 0, 198)
      c.fillText(name, 0, 0, 198)
      c.restore()
    }
    if (this.city && k < 0.27) {
      const occupied: Array<[number, number, number]> = []
      c.font = '700 12px Arial'
      c.fillStyle = '#f0c88c'
      for (const district of this.city.districts) {
        const px = sx(district.x),
          py = sy(district.z)
        if (px < 22 || px > w - 22 || py < 12 || py > h - 12) continue
        const radius = Math.min(71, c.measureText(district.name).width / 2)
        if (occupied.some(([u, v, w]) => Math.abs(v - py) < 15 && Math.abs(px - u) < w + radius + 3)) continue
        occupied.push([px, py, radius])
        c.strokeText(district.name, px, py, 142)
        c.fillText(district.name, px, py, 142)
      }
    }
    c.restore()
    const overview =
      k < 0.13 && this.filter === 'all' && !get('atlasQuery').value.trim() && !get('atlasComplete').checked
    const rows = overview ? [] : (this.index?.crop(this.center, bounds.x + 12 / k, bounds.z + 12 / k) ?? [])
    // Explicit selection always comes to the front, even in a shared building.
    const picked = this.selected
    this.dots = groupDots(
      rows.filter((p) => p !== picked),
      this.center,
      w,
      h,
      k,
    )
    if (picked) this.dots.push({ x: sx(picked.x), y: sy(picked.z), members: [picked] })
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineCap = 'round'
    c.lineJoin = 'round'
    for (const dot of this.dots) {
      const p = dot.members[0],
        count = dot.members.length
      const selected = p === picked,
        marked = this.marked && dot.members.includes(this.marked)
      const multi = count > 1
      const color = categories[p.group][1]
      const r = selected ? 18 : multi ? 16 : 12.5
      c.save()
      c.translate(dot.x, dot.y)
      c.beginPath()
      c.arc(0, 0, r, 0, Math.PI * 2)
      c.fillStyle = multi ? '#17243b' : color
      c.strokeStyle = selected || marked ? '#d3fc52' : multi ? '#91a9c9' : '#0c172a'
      c.lineWidth = selected || marked ? 4 : 2.3
      c.fill()
      c.stroke()
      if (multi) {
        c.fillStyle = '#f8fbff'
        c.font = count < 100 ? 'bold 14px Arial' : 'bold 12px Arial'
        c.fillText(String(count), 0, 0.4)
      } else {
        c.scale(r / 18, r / 18)
        c.translate(-12, -12)
        c.strokeStyle = '#12203a'
        c.lineWidth = 2.4
        c.stroke(this.icons.get(p.group)!)
      }
      c.restore()
    }
    if (
      !picked &&
      this.filter === 'all' &&
      !get('atlasQuery').value.trim() &&
      !get('atlasComplete').checked
    ) {
      const a = sx(station.x),
        b = sy(station.z)
      if (a > 0 && a < w && b > 0 && b < h) {
        c.save()
        c.fillStyle = '#ffca73'
        c.strokeStyle = '#101d30'
        c.lineWidth = 3
        c.beginPath()
        c.arc(a, b, 6, 0, Math.PI * 2)
        c.fill()
        c.stroke()
        c.font = 'bold 13px Arial'
        c.textAlign = 'right'
        c.strokeText('ВОКЗАЛ', a - 11, b)
        c.fillText('ВОКЗАЛ', a - 11, b)
        c.restore()
      }
    }
    this.drawTravel(sx, sy)
    this.playerGlyph(sx(this.player.x), sy(this.player.z))
    if (picked) {
      const px = sx(picked.x),
        py = sy(picked.z) - 48
      if (px > 0 && py > 10 && px < w && py < h) {
        c.font = '700 15px Arial'
        const size = Math.min(w - 16, 260, c.measureText(picked.name).width + 26)
        const left = clamp(px - size * 0.5, 8, w - size - 8)
        c.fillStyle = '#d3fc52'
        c.beginPath()
        c.roundRect(left, py - 15, size, 30, 8)
        c.fill()
        c.fillStyle = '#0a1729'
        c.fillText(picked.name, left + size / 2, py, size - 18)
      }
    }
    const span = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].filter((n) => n * k < 92).at(-1) ?? 5
    label('atlasScale', span >= 1000 ? span / 1000 + ' км' : span + ' м')
    el('atlasScale').style.width = span * k + 'px'
    label(
      'atlasGuide',
      this.focusList
        ? 'Выбери место из списка или на карте'
        : this.city
          ? 'Клик — выбрать точку · Enter — выбрать центр карты'
          : 'Тяни карту · Колесо — масштаб · Выбери точку',
    )
  }
  private drawTravel(sx: (x: number) => number, sy: (z: number) => number) {
    if (!this.city) return
    const c = this.c,
      req = this.travel.request
    c.save()
    c.strokeStyle = '#d9e9ff8a'
    c.lineWidth = 1.3
    const mx = this.w / 2,
      my = this.h / 2
    c.beginPath()
    c.moveTo(mx - 7, my)
    c.lineTo(mx + 7, my)
    c.moveTo(mx, my - 7)
    c.lineTo(mx, my + 7)
    c.stroke()
    if (req) {
      const x = sx(req.target.x),
        y = sy(req.target.z)
      c.strokeStyle = req.status === 'error' ? '#ff9b84' : '#ffca73'
      c.lineWidth = 3
      c.beginPath()
      c.arc(x, y, 10, 0, Math.PI * 2)
      c.stroke()
      if (req.spot) {
        const u = sx(req.spot.x),
          v = sy(req.spot.z)
        c.setLineDash([4, 4])
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(u, v)
        c.stroke()
        c.setLineDash([])
        c.fillStyle = '#ffca73'
        c.beginPath()
        c.arc(u, v, 5, 0, Math.PI * 2)
        c.fill()
      }
    }
    c.restore()
  }
  private playerGlyph(x: number, y: number) {
    const c = this.c
    c.save()
    c.translate(x, y)
    c.rotate(this.player.a)
    c.beginPath()
    c.arc(0, 0, 18, 0, Math.PI * 2)
    c.fillStyle = '#d3fc5244'
    c.fill()
    c.lineWidth = 3
    c.strokeStyle = '#0f192d'
    c.fillStyle = '#d3fc52'
    c.beginPath()
    c.moveTo(0, -15)
    c.lineTo(11, 11)
    c.lineTo(0, 7)
    c.lineTo(-11, 11)
    c.closePath()
    c.fill()
    c.stroke()
    c.restore()
  }
}
