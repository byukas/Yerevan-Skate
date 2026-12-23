import { loadPhotoFronts } from './world/CascadePilot'
import * as T from 'three'
import { loadFrontages, outerDirectory, type ShopIndex } from './world/Frontages'
import { CityStream } from './world/CityStream'
import type { TravelSpot } from './ui/PlacesMap'
import { bumpCrowd, type CrowdContact } from './world/CrowdImpact'
import { CityBuilder } from './world/CityBuilder'
import {
  initMap,
  resetTraffic,
  setParkingFilter,
  animateCrowd,
  blocked,
  validMove,
  citizens,
  showArrivalPickup,
} from './world/Kentron'
import { south, type SouthDrop } from './world/South'
import { traffic } from './world/Map'
import { Waypoints } from './world/Waypoints'
import { RendererSetup, levels } from './scene/RendererSetup'
import { SkaterController } from './player/SkaterController'
import { CameraRig } from './player/CameraRig'
import { MotorMode } from './player/MotorMode'
import type { Vehicle } from './world/Kentron'
import { TouchDrive } from './player/TouchDrive'
import { MouseDrive } from './player/MouseDrive'
import { bindCameraPointer } from './player/CameraPointer'
import { MissionManager } from './missions/MissionManager'
import { SoundEngine } from './audio/SoundEngine'
import { bindFullscreen } from './ui/Fullscreen'
import { el, HUD, label } from './ui/HUD'
import { readPeriod, savePeriod } from './scene/Period'

type State = 'title' | 'playing' | 'pause' | 'result' | 'places'
const renderer = new RendererSetup(el('scene') as HTMLCanvasElement)
const camera = new CameraRig(renderer.camera),
  sound = new SoundEngine()
let photoPending = false
let fullscreen: ReturnType<typeof bindFullscreen>
let fullscreenNoticeTimer = 0
let p: SkaterController, m: MissionManager, hud: HUD, city: CityBuilder, markers: Waypoints
let state: State = 'title',
  returnTo: State = 'title',
  t = 0,
  time = 0,
  debt = 0,
  booted = false,
  resizeQueued = false
const wheels = new MotorMode()
const carInput = { throttle: 0, steer: 0, brake: false, boost: false }
let nextSeatProbe = 0
const step = 1 / 120
const crowdHit: CrowdContact = { strength: 0, side: 0, relative: 0 }
const crowdSpace = (x: number, z: number) => validMove(x, z) && !blocked(x, z, 0.29)
const scene = () => (state === 'playing' && renderer.ready ? renderer.canvas : undefined)
const coarse = matchMedia('(pointer: coarse)')
let screenControls = coarse.matches
let touchOverride: boolean | undefined
function showScreenControls(on: boolean) {
  screenControls = on
  document.documentElement.toggleAttribute('data-touch', on)
  el('touchMode').setAttribute('aria-pressed', String(on))
  if (!on) controlsTouch.cancel()
}
const mouse = new MouseDrive(
  document,
  () => (camera.orbit ? undefined : scene()),
  (mode) => {
    const button = el('mouseDrive')
    button.setAttribute('aria-pressed', String(mode === 'locked' || mode === 'window'))
    label(
      'mouseMode',
      mode === 'pending'
        ? 'Включаем…'
        : mode === 'locked' || mode === 'window'
          ? 'Захват мыши · Esc'
          : 'Захват мыши',
    )
    if (mode === 'off') {
      camera.releaseLook()
      if (el('alert').textContent?.match(/^(Мышь задаёт курс|Без захвата)/)) hud.toast('')
    }
    if (mode === 'locked') hud.toast('Мышь задаёт курс • W вперёд • Esc освободить курсор')
    if (mode === 'window') hud.toast('Без захвата • веди мышью над дорогой • Esc выключить')
  },
)
const controlsTouch = new TouchDrive(
  el('stick'),
  el('stickThumb'),
  () => screenControls && !!scene() && !camera.orbit && !mouse.engaged,
  () => ({ yaw: camera.viewYaw, tilt: camera.viewTilt }),
  () => sound.unlock(),
  () => camera.releaseLook(),
)
const stopViewDrag = bindCameraPointer(
  document,
  camera,
  scene,
  () => !mouse.engaged,
  {
    begin: () => {
      controlsTouch.cancel()
      return mouse.hold(camera.viewYaw, camera.viewTilt)
    },
    move: (x, y) => mouse.drag(x, y),
    end: () => mouse.release(),
  },
  {
    begin: () => controlsTouch.look(),
    move: (x, y) => controlsTouch.move(x, y),
    end: () => controlsTouch.endLook(),
  },
)
function mouseMode() {
  if (mouse.engaged) return mouse.stop()
  if (state === 'title') start(-1)
  if (state !== 'playing' || camera.orbit) return
  stopViewDrag()
  controlsTouch.cancel()
  mouse.request(p.a)
}
function change(s: State) {
  stopViewDrag()
  controlsTouch.cancel()
  renderer.interrupt()
  probeAt = 0
  sampled = 0
  periods.length = 0
  if (s === 'title' || s === 'playing') renderer.showcase(s === 'title')
  state = s
  if (s !== 'playing') mouse.stop()
  else mouse.align(p.a)
  el('mouseDrive').hidden = camera.orbit && s !== 'title'
  el('touch').hidden = camera.orbit || s !== 'playing'
  el('retry').hidden = camera.orbit || s !== 'playing'
  p.keys.reset()
  debt = 0
  el('title').hidden = s !== 'title'
  el('overlay').hidden = s !== 'pause'
  el('game').hidden = s === 'title' || s === 'pause' || s === 'places'
  el('result').hidden = s !== 'result'
  el('menu').hidden = s !== 'playing'
  el('tools').hidden = s === 'pause' || s === 'result' || s === 'places'
  if (s === 'title') hud.ready()
  if (s === 'result') hud.result()
}
let stream: CityStream | undefined
let connecting: Promise<void> | undefined
let mapVisit = 0
function connectCity() {
  if (stream) return Promise.resolve()
  return (connecting ??= CityStream.open({
    invalidate: (x, z, size) => {
      city?.invalidate(x, z, size)
      wheels.invalidate()
    },
    notice: (s) => hud?.toast(s),
    expand: () => {
      void expandDirectory()
    },
  })
    .then((value) => {
      stream = value
    })
    .catch(() => {
      connecting = undefined
    }))
}
let book: ShopIndex | undefined
let mapStart: TravelSpot | undefined
let freeStart: SouthDrop | undefined
let reloading = false
async function expandDirectory() {
  if (stream?.manifest.directory && book)
    await outerDirectory(book, () => {
      stream?.refreshShops()
      places = undefined
    })
}
function land(spot: TravelSpot) {
  clearVehicle()
  m.start(-1, false)
  mapStart = spot
  freeStart = undefined
  p.respawn(spot.x, spot.z, spot.a)
  camera.orbit = false
  camera.snap()
  resetTraffic()
  traffic(t, p.x, p.z)
  time = 0
  change('playing')
  hud.toast(spot.street + ' • W — разгон')
}
async function restartDrop() {
  const here = mapStart,
    s = stream
  if (!here || !s || reloading) return
  reloading = true
  try {
    const spot = await s.prepare(here.x, here.z)
    if (state === 'playing' && m.id === -1 && here === mapStart && s.accept(spot)) land(spot)
  } catch {
    if (state === 'playing') hud.toast('Не удалось вернуть старт. Выбери точку на карте B.')
  } finally {
    reloading = false
  }
}
function start(i: number, move = true, drop?: SouthDrop) {
  clearVehicle()
  mapStart = undefined
  freeStart = drop
  m.start(i, move && !drop)
  if (drop) {
    const spot = south[drop]
    p.respawn(spot.x, spot.z, spot.a)
  }
  if (!move) p.speed = 0
  camera.orbit = false
  camera.snap()
  change('playing')
  hud.toast(
    drop
      ? south[drop].name + ' • W — разгон'
      : i === 0
        ? ''
        : i === 1
          ? 'Набери ход • олли у полосы'
          : i === 2
            ? 'A / D • направляй в ворота'
            : i === 3
              ? 'Связка до 2 500 очков'
              : i === 4
                ? 'Олли вдоль зелёных тумб'
                : 'В свободном режиме водитель ждёт у Каскада • 24 м вперёд от старта',
  )
}
function carPrompt(mode: 'exit' | 'take' | 'park') {
  const words =
    mode === 'exit' ? 'Выйти из машины' : mode === 'take' ? 'Забрать машину у водителя' : 'Сесть в машину'
  const btn = el('carTouch')
  if (btn.getAttribute('aria-label') === words) return
  btn.setAttribute('aria-label', words)
  btn.setAttribute('title', words)
  btn
    .querySelector('use')!
    .setAttribute(
      'href',
      mode === 'exit' ? '#leaveCarGlyph' : mode === 'take' ? '#occupiedCarGlyph' : '#carGlyph',
    )
  el('carKey').querySelector('span')!.textContent = words
}
function carUI(active: boolean) {
  const root = document.documentElement
  root.toggleAttribute('data-driving', active)
  root.removeAttribute('data-car-near')
  p.setSkating(!active)
  carPrompt(active ? 'exit' : 'park')
  el('stick').setAttribute(
    'aria-label',
    active ? 'Руль: влево или вправо' : 'Джойстик: направление и скорость',
  )
  el('touchActions').setAttribute(
    'aria-label',
    active ? 'Педали и выход из автомобиля' : 'Ускорение, прыжок и трюки',
  )
  nextSeatProbe = 0
}
function clearVehicle() {
  wheels.reset()
  carUI(false)
}
function switchDriver(car?: Vehicle) {
  if (state !== 'playing' || camera.orbit || m.id >= 0) return false
  if (wheels.active) {
    const result = wheels.exit(p)
    if (result !== 'ok') {
      hud.toast(
        result === 'moving'
          ? 'Сначала остановись'
          : result === 'wait'
            ? 'Дождись, пока водитель выйдет'
            : 'Двери перекрыты. Переставь машину.',
      )
      return true
    }
    hud.toast('Снова на скейте')
  } else {
    const parked = car ?? wheels.near(p)
    if (!parked) return false
    const driver = wheels.occupied(parked)
    if (!wheels.enter(p, parked)) {
      if (driver) {
        hud.toast('Дождись остановки и подойди к двери')
        return true
      }
      return false
    }
    if (driver) sound.door()
    hud.toast(
      driver
        ? 'Водитель выходит • через секунду можно ехать'
        : screenControls
          ? 'Руль слева • педали справа'
          : 'W • газ    A / D • руль    S • тормоз и задний ход',
    )
  }
  stopViewDrag()
  mouse.stop()
  controlsTouch.cancel()
  p.keys.reset()
  camera.snap()
  carUI(wheels.active)
  return true
}
function startCar() {
  start(-1)
  traffic(t, p.x, p.z)
  const car = wheels.starter(p)
  if (car) switchDriver(car)
  else hud.toast('Подойди к припаркованной машине, чтобы сесть')
}
function updateCarPrompt(now: number) {
  if (now < nextSeatProbe) return
  nextSeatProbe = now + 100
  const playing = state === 'playing' && !camera.orbit
  const near = playing && !wheels.active && m.id < 0 ? wheels.near(p) : undefined
  const take = !!near && wheels.occupied(near)
  document.documentElement.toggleAttribute('data-car-near', !!near)
  document.documentElement.toggleAttribute('data-take-car', take)
  carPrompt(wheels.active ? 'exit' : take ? 'take' : 'park')
  el('carKey').hidden = !playing || !(near || wheels.active)
}
function overlay(help = false) {
  if (state !== 'pause') returnTo = state
  hud.fillMenu()
  change('pause')
  el('list').hidden = help
  el('help').hidden = !help
  label('resume', returnTo === 'title' ? 'На заставку' : 'Продолжить')
}
function resume() {
  change(returnTo)
}
function interact() {
  if (state === 'title') start(-1)
  else if (state === 'pause') resume()
  else if (state === 'result') start(-1, false)
  else if (wheels.active) {
    hud.toast('Чтобы начать задание, выйди из машины')
  } else {
    const id = m.id,
      stage = m.stage
    m.action()
    if (m.id !== id || m.stage !== stage) {
      mouse.align(p.a)
      stopViewDrag()
      controlsTouch.cancel()
    }
    camera.snap()
  }
}
function setMobilePressed(tool: string, pressed: boolean) {
  document.querySelector('[data-mobile-tool="' + tool + '"]')?.setAttribute('aria-pressed', String(pressed))
}
function light(day: boolean, store = true) {
  if (store && renderer.day === day) return
  probeAt = 0
  renderer.setDay(day)
  if (store) savePeriod(day)
  document.documentElement.dataset.light = day ? 'day' : 'night'
  const clock = day ? '14:24' : '00:24'
  label('cityClock', clock)
  label('menuClock', clock)
  label('sessionLabel', day ? 'DAY SESSION' : 'NIGHT SESSION')
  label('periodWord', day ? 'DAY' : 'NIGHT')
  el('day').setAttribute('aria-pressed', String(day))
  el('night').setAttribute('aria-pressed', String(!day))
  setMobilePressed('day', day)
  setMobilePressed('night', !day)
}
function quality() {
  probeAt = 0
  renderer.cycle()
  el('quality').querySelector('span')!.textContent = levels[renderer.mode]
  const mobileQuality = document.querySelector('[data-mobile-tool="quality"] span')
  if (mobileQuality) mobileQuality.textContent = 'Графика: ' + levels[renderer.mode]
  el('meter').hidden = false
}
function volume() {
  sound.toggle()
  el('sound')
    .querySelector('use')!
    .setAttribute('href', sound.mute ? '#nosound' : '#speaker')
  el('sound').setAttribute('aria-pressed', String(!sound.mute))
  setMobilePressed('sound', !sound.mute)
  document
    .querySelector('[data-mobile-tool="sound"] use')
    ?.setAttribute('href', sound.mute ? '#nosound' : '#speaker')
}
// Export exactly the next displayed world frame. No replay, network or extra
// camera render. WebGL readback happens before the drawing buffer is released.
function photo() {
  if (state === 'title' || state === 'playing') photoPending = true
}
function saveFrame() {
  photoPending = false
  renderer.canvas.toBlob((blob) => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'Yerevan-After-Dark-' + Date.now() + '.png'
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 20000)
  }, 'image/png')
}
// Optional diagnostics run on presented world frames; pauses interrupt the sample.
let probeAt = 0,
  sampled = 0
const periods: number[] = []
function observe(now: number) {
  if (!probeAt || now < probeAt || !renderer.ready) return
  if (state !== 'playing' || camera.orbit) {
    probeAt = 0
    return
  }
  if (sampled) periods.push(now - sampled)
  sampled = now
  if (now - probeAt < 4000 || !periods.length) return
  periods.sort((a, b) => a - b)
  const n = periods.length
  const dt = periods.reduce((a, b) => a + b, 0)
  console.info(
    'KENTRON-FRAMES',
    JSON.stringify({
      fps: +((n * 1000) / dt).toFixed(1),
      p50: +periods[Math.floor(n * 0.5)].toFixed(1),
      p95: +periods[Math.floor(n * 0.95)].toFixed(1),
      max: +periods[n - 1].toFixed(1),
      backend: renderer.backend,
      pixels: renderer.dimensions,
      quality: levels[renderer.mode],
      light: renderer.day ? 'day' : 'night',
      job: m.id,
      meters: [Math.round(p.x), Math.round(p.z)],
      tris: renderer.draws,
    }),
  )
  probeAt = 0
}
let places: import('./ui/PlacesMap').PlacesMap | undefined
const modal = el('atlasPanel') as HTMLDialogElement
async function openMap() {
  if (state !== 'title' && state !== 'playing') return
  const previous = state,
    visit = ++mapVisit
  let arrival: TravelSpot | undefined
  stream?.cancel()
  change('places')
  sound.drive(p, false)
  el('atlasClose').onclick = () => modal.close()
  modal.onclose = () => {
    places?.hide()
    time = 0
    stream?.cancel()
    if (arrival) land(arrival)
    else change(previous)
  }
  modal.showModal()
  try {
    label('atlasCount', 'Загружаем карту и справочник…')
    const { PlacesMap } = await import('./ui/PlacesMap')
    await connectCity()
    await expandDirectory()
    if (!modal.open || visit !== mapVisit) return
    places ??= new PlacesMap()
    await places.show(
      p,
      hud.pin,
      (place) => {
        hud.pin = place
      },
      m.id < 0,
      stream?.actions((spot) => {
        if (!modal.open || state !== 'places' || arrival || !stream?.accept(spot)) {
          label('atlasTravelStatus', 'Точка изменилась. Выбери место заново.')
          return
        }
        arrival = spot
        modal.close()
      }),
    )
    if (!stream && visit === mapVisit)
      label('atlasScope', 'Доступен центр · для переноса открой карту ещё раз')
  } catch {
    label('atlasCount', 'Не удалось загрузить места. Открой карту ещё раз.')
  }
}
function input(code: string, on: boolean) {
  if (!booted || state === 'places') return
  if (on && code === 'KeyW' && !el('meter').hidden && !probeAt) {
    probeAt = performance.now() + 600
    sampled = 0
    periods.length = 0
  }
  if (on) {
    sound.unlock()
    if (code === 'Escape' && fullscreen.consumesEscape()) return
    if (code === 'Escape' && mouse.engaged) {
      stopViewDrag()
      mouse.stop()
      return
    }
    if (code.startsWith('Digit') && /^Digit[0-5]$/.test(code)) {
      start(Number(code.at(-1)) - 1)
      return
    }
    switch (code) {
      case 'Digit6':
      case 'Digit7':
        start(-1, true, code === 'Digit6' ? 'avenue' : 'square')
        return
      case 'Enter':
      case 'NumpadEnter':
        interact()
        return
      case 'KeyB':
        void openMap()
        return
      case 'KeyM':
      case 'Escape':
        state === 'pause' ? resume() : overlay()
        return
      case 'KeyH':
        state === 'pause' && !el('help').hidden ? resume() : overlay(true)
        return
      case 'KeyV':
        volume()
        return
      case 'KeyN':
        photo()
        return
      case 'KeyT':
        if (state === 'playing' || state === 'title') light(!renderer.day)
        return
      case 'KeyP':
        el('meter').hidden = !el('meter').hidden
        return
      case 'KeyL':
        quality()
        return
      case 'KeyR':
        if (state === 'playing' && m.id === -1 && mapStart) void restartDrop()
        else if (state !== 'pause' && state !== 'title')
          start(m.id, true, m.id === -1 ? freeStart : undefined)
        return
      case 'KeyC':
        if (state === 'playing') {
          probeAt = 0
          stopViewDrag()
          controlsTouch.cancel()
          mouse.stop()
          camera.toggle()
          el('mouseDrive').hidden = camera.orbit
          el('touch').hidden = el('retry').hidden = camera.orbit
          p.keys.reset()
          hud.toast(
            camera.orbit
              ? 'Диорама • зажми мышь и тяни'
              : wheels.active
                ? 'Снова за рулём'
                : 'Снова на скейте',
          )
        }
        return
    }
  }
  if (state !== 'playing' || camera.orbit) return
  const k = p.keys
  if (on && code === 'KeyE' && switchDriver()) return
  switch (code) {
    case 'KeyW':
    case 'ArrowUp':
      k.push = on
      break
    case 'KeyS':
    case 'ArrowDown':
      k.stop = on
      break
    case 'KeyA':
    case 'ArrowLeft':
      k.left = on
      break
    case 'KeyD':
    case 'ArrowRight':
      k.right = on
      break
    case 'Space':
      if (on) k.jump = k.pressed = true
      else if (k.jump) {
        k.jump = false
        k.pop = true
      }
      break
    case 'ShiftLeft':
    case 'ShiftRight':
      k.fast = on
      break
    case 'KeyQ':
    case 'KeyJ':
      if (on) k.trick = 1
      break
    case 'KeyK':
    case 'KeyE':
      if (on) k.trick = 2
      break
  }
}
function fitCanvas() {
  if (resizeQueued) return
  resizeQueued = true
  requestAnimationFrame(() => {
    resizeQueued = false
    if (renderer.ready) renderer.resize()
  })
}
function bind() {
  fullscreen = bindFullscreen(
    document,
    el('fullscreen') as HTMLButtonElement,
    (message) => {
      const notice = el('fullscreenNotice')
      window.clearTimeout(fullscreenNoticeTimer)
      label('fullscreenNotice', message)
      notice.hidden = !message
      if (message)
        fullscreenNoticeTimer = window.setTimeout(() => {
          notice.hidden = true
        }, 4600)
    },
    () => {
      stopViewDrag()
      controlsTouch.cancel()
      // The browser owns viewport dimensions; read them after layout updates.
      fitCanvas()
    },
  )
  // Do not run an audio or other activation-gated action before fullscreen.
  el('fullscreen').onclick = () => {
    void fullscreen.toggle()
    el('fullscreen').blur()
  }
  const controls: Record<string, () => void> = {
    mouseDrive: mouseMode,
    touchMode: () => showScreenControls((touchOverride = !screenControls)),
    retry: () => {
      if (state === 'pause') {
        if (returnTo === 'title') return start(-1)
        resume()
      }
      input('KeyR', true)
    },
    drop: () => start(-1),
    driveStart: startCar,
    carTouch: () => {
      switchDriver()
    },
    carKey: () => {
      switchDriver()
    },
    pick: () => overlay(),
    free: () => start(-1),
    menu: () => overlay(),
    keys: () => overlay(true),
    help2: () => overlay(true),
    back: () => overlay(),
    cityMap: openMap,
    expandMap: openMap,
    pinTarget: openMap,
    quality,
    day: () => light(true),
    night: () => light(false),
    photo,
    sound: volume,
    close: resume,
    resume,
    action: interact,
  }
  for (const [id, f] of Object.entries(controls))
    el(id).onclick = () => {
      sound.unlock()
      f()
      el(id).blur()
    }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-mobile-tool]'))
    button.onclick = () => {
      el(button.dataset.mobileTool!).click()
      button.blur()
    }
  setMobilePressed('sound', !sound.mute)
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-south]')) {
    button.onclick = () => {
      sound.unlock()
      start(-1, true, button.dataset.south as SouthDrop)
      button.blur()
    }
  }
  el('quests').onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button')
    if (b) start(Number(b.dataset.job))
  }
  el('result').onclick = (e) => {
    const op = (e.target as HTMLElement).dataset.op
    if (op === 'again') start(m.id)
    if (op === 'ride') start(-1, false)
    if (op === 'choices') overlay()
  }
  showScreenControls(screenControls)
  coarse.addEventListener('change', (e) => {
    if (touchOverride === undefined) showScreenControls(e.matches)
  })
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch' && !screenControls && touchOverride === undefined) {
        if (mouse.engaged) {
          stopViewDrag()
          mouse.stop()
        }
        showScreenControls(true)
      }
    },
    { capture: true, passive: true },
  )
  for (const button of document.querySelectorAll<HTMLButtonElement>('#touch button[data-pad]'))
    controlsTouch.button(button, button.dataset.pad as Parameters<TouchDrive['button']>[1])
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.code === 'Tab') return
    if (state === 'places') {
      if (
        !e.repeat &&
        e.code === 'KeyB' &&
        !(e.target instanceof HTMLInputElement && e.target.type === 'search')
      )
        modal.close()
      return
    }
    if (
      (e.code === 'Enter' || e.code === 'Space') &&
      e.target instanceof HTMLButtonElement &&
      e.target.matches(':focus-visible')
    )
      return
    if (['ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'Space', 'Enter'].includes(e.code))
      e.preventDefault()
    if (!e.repeat) input(e.code, true)
  })
  window.addEventListener('keyup', (e) => input(e.code, false))
  window.addEventListener('blur', () => {
    mouse.stop()
    stopViewDrag()
    controlsTouch.cancel()
    p.keys.reset()
  })
  document.addEventListener('visibilitychange', () => {
    time = 0
    if (document.hidden) {
      p.keys.reset()
      if (state === 'playing') overlay()
      sound.drive(p, false)
    }
  })
  document.addEventListener('wheel', (e) => {
    if (state === 'playing' && camera.orbit) camera.zoom(e.deltaY)
  })
  window.addEventListener('resize', fitCanvas)
  window.visualViewport?.addEventListener('resize', fitCanvas)
  screen.orientation?.addEventListener('change', () => controlsTouch.cancel())
}
function frame(now: number) {
  // The directory owns the screen: no simulation, 3D draws, HUD repaints or debt.
  if (state === 'places') {
    requestAnimationFrame(frame)
    return
  }
  const dt = time ? Math.min(0.105, (now - time) / 1000) : 0.0167
  time = now
  const running = state === 'playing' && !camera.orbit && renderer.ready
  const title = state === 'title' || (state === 'pause' && returnTo === 'title')
  if (state !== 'pause' && state !== 'result') t += dt
  if (running) {
    stream?.update(p.x, p.z, now)
    debt += dt
    let crowdReady = false
    while (debt >= step) {
      traffic(t - debt, p.x, p.z)
      wheels.tickScene(step)
      if (!crowdReady && m.id < 0) {
        animateCrowd(t)
        crowdReady = true
      }
      const oldX = p.x,
        oldZ = p.z
      const touchFrame = controlsTouch.sample()
      if (wheels.active) {
        const k = p.keys
        const aim = mouse.tick(p, step)
        const steer = Number(k.right) - Number(k.left) + (touchFrame?.balance ?? 0)
        const left = Number(k.stop || controlsTouch.reverse),
          right = Number(k.push || controlsTouch.gas)
        carInput.throttle = right - left
        carInput.brake = k.jump || !!touchFrame?.brake || !!(left && right)
        carInput.boost = k.fast
        carInput.steer =
          steer ||
          (aim === undefined
            ? 0
            : Math.max(-1, Math.min(1, Math.atan2(Math.sin(aim - p.a), Math.cos(aim - p.a)) * 1.7)))
        wheels.tick(p, carInput, step)
        if (wheels.drive.impact) sound.cue('fall')
        if (wheels.drive.disabledNow) hud.toast('Машина заглохла • остановись и выйди')
      } else p.tick(step, mouse.tick(p, step) ?? controlsTouch.heading, touchFrame)
      if (
        m.id < 0 &&
        crowdReady &&
        bumpCrowd(citizens, t, oldX, oldZ, p.x, p.z, p.y, p.speed, crowdSpace, wheels.drive.vehicle, crowdHit)
      ) {
        if (wheels.active) wheels.drive.hitCrowd(crowdHit.strength, crowdHit.side)
        else p.hitCrowd(crowdHit.strength, crowdHit.side)
        sound.crowdImpact(crowdHit.strength, wheels.active)
        camera.hit(crowdHit.strength, crowdHit.side, wheels.active)
      }
      if (touchFrame) controlsTouch.consume()
      m.tick(step)
      debt -= step
      if (m.result) {
        change('result')
        break
      }
    }
  } else if (title || (camera.orbit && state === 'playing')) traffic(t, p.x, p.z)
  if ((state !== 'pause' && state !== 'result') || !renderer.fps) {
    camera.update(
      dt,
      p,
      t,
      title,
      mouse.aim ?? (wheels.active ? controlsTouch.lookAim : controlsTouch.aim),
      wheels.active,
    )
    if (!wheels.active) p.animate(t)
    city.animate(t, renderer.camera, renderer.day)
    markers.update(m, t, title)
    renderer.render(now)
    if (probeAt) observe(now)
    if (photoPending && renderer.ready) saveFrame()
  }
  updateCarPrompt(now)
  hud.update(
    now,
    state === 'playing',
    camera.orbit,
    !!mouse.aim,
    screenControls,
    wheels.active,
    wheels.drive.speed < -0.08,
    wheels.drive.vehicle?.damage ?? 0,
  )
  sound.drive(p, running, wheels.active)
  requestAnimationFrame(frame)
}
async function bootstrap() {
  const dynamic = new T.Group()
  const pictures = loadPhotoFronts()
  const names = loadFrontages().catch(() => undefined)
  const req = await fetch(import.meta.env.BASE_URL + 'kentron.json')
  if (!req.ok) throw Error('Карта Еревана недоступна')
  initMap(await req.json())
  setParkingFilter(wheels.validBay)
  showArrivalPickup(true)
  // Only the lightweight municipal outline is needed alongside the centre.
  // Missing optional data must not break the five original missions.
  void connectCity()
  const [frontages] = await Promise.all([names, pictures])
  book = frontages ?? new Map()
  city = new CityBuilder(book)
  dynamic.add(city.moving)
  p = new SkaterController(dynamic)
  m = new MissionManager(p)
  m.onCue = (k) => sound.cue(k)
  markers = new Waypoints(new T.Group(), city.tex)
  // isolate the beacon layer, so title visibility cannot hide the other city models
  dynamic.add(markers.layer)
  hud = new HUD(m, renderer)
  await renderer.init(city.fixed, dynamic)
  light(readPeriod(), false)
  traffic(0)
  bind()
  booted = true
  change('title')
  requestAnimationFrame(frame)
}
bootstrap().catch((e) => {
  label('progress', 'Не удалось открыть 3D-сцену. Обнови вкладку.')
  console.error(e)
})
