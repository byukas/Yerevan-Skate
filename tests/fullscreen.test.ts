import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { bindFullscreen } from '../src/ui/Fullscreen'

function setup(opts: { supported?: boolean; prefixed?: boolean; reject?: boolean; blocked?: boolean } = {}) {
  const { supported = true, prefixed = false, reject = false, blocked = false } = opts
  const events = Object.assign(new EventTarget(), {
    documentElement: {} as HTMLElement,
    fullscreenElement: null as Element | null,
    webkitFullscreenElement: null as Element | null,
    fullscreenEnabled: blocked ? false : undefined,
  })
  const notices: string[] = []
  let calls = 0,
    exits = 0,
    resizes = 0
  const values = new Map<string, string>()
  const attr = {
    title: '',
    hidden: true,
    setAttribute(key: string, val: string) {
      values.set(key, val)
    },
    querySelector() {
      return { setAttribute: this.setAttribute }
    },
  }
  const doc = events as unknown as Document
  const root = events.documentElement
  const move = (inside: boolean) => {
    if (prefixed) events.webkitFullscreenElement = inside ? root : null
    else events.fullscreenElement = inside ? root : null
    events.dispatchEvent(new Event(prefixed ? 'webkitfullscreenchange' : 'fullscreenchange'))
  }
  if (supported && !prefixed) {
    root.requestFullscreen = (settings) => {
      assert.equal(settings?.navigationUI, 'hide')
      calls++
      return reject ? Promise.reject(new TypeError('Not allowed')) : Promise.resolve().then(() => move(true))
    }
    doc.exitFullscreen = () => {
      exits++
      return Promise.resolve().then(() => move(false))
    }
  }
  if (prefixed)
    Object.assign(events, {
      webkitExitFullscreen: () => {
        exits++
        move(false)
      },
    })
  if (prefixed || blocked)
    Object.assign(root, {
      webkitRequestFullscreen: () => {
        calls++
        if (prefixed) move(true)
      },
    })
  const controller = bindFullscreen(
    doc,
    attr as unknown as HTMLButtonElement,
    (m) => notices.push(m),
    () => {
      resizes++
    },
  )
  return {
    attr,
    root,
    doc,
    events,
    values,
    notices,
    move,
    controller,
    calls: () => calls,
    exits: () => exits,
    resizes: () => resizes,
  }
}

test('Browser state drives icon, ARIA, native exit and one resize; request runs synchronously in user gesture', async () => {
  const a = setup()
  assert.equal(a.attr.hidden, false)
  assert.equal(a.values.get('href'), '#fullscreenEnter')
  assert.equal(a.values.get('aria-pressed'), 'false')
  assert.equal(a.values.get('aria-label'), 'На весь экран')
  assert.equal(a.controller.consumesEscape(), false)
  const first = a.controller.toggle()
  assert.equal(a.calls(), 1)
  assert.equal(a.controller.active, false)
  await Promise.all([first, a.controller.toggle()])
  assert.equal(a.calls(), 1)
  assert.equal(a.doc.fullscreenElement, a.root)
  assert.equal(a.values.get('aria-pressed'), 'true')
  assert.equal(a.values.get('href'), '#fullscreenExit')
  assert.equal(a.resizes(), 1)
  assert.equal(a.controller.consumesEscape(), true)
  await a.controller.toggle()
  assert.equal(a.exits(), 1)
  assert.equal(a.doc.fullscreenElement, null)
  assert.equal(a.values.get('aria-pressed'), 'false')
  assert.equal(a.values.get('href'), '#fullscreenEnter')
  assert.equal(a.resizes(), 2)
  await a.controller.toggle()
  a.move(false) // Browser's own exit (e.g. Escape), not a game command.
  assert.equal(a.controller.active, false)
  assert.equal(a.controller.consumesEscape(), true)
  assert.equal(a.resizes(), 4)
})

test('Unsupported or policy-disabled modes show a notice and never pretend fullscreen or bypass policy', async () => {
  for (const opts of [{ supported: false }, { blocked: true }]) {
    const a = setup(opts)
    await a.controller.toggle()
    assert.equal(a.calls(), 0)
    assert.equal(a.controller.active, false)
    assert.equal(a.values.get('aria-pressed'), 'false')
    assert.match(a.notices.at(-1)!, /недоступен/)
    assert.equal(a.resizes(), 0)
  }
})

test('Failed requests leave a usable toggle and never trigger a false resize', async () => {
  const a = setup({ reject: true })
  await a.controller.toggle()
  assert.match(a.notices.at(-1)!, /не разрешил/)
  await a.controller.toggle()
  assert.equal(a.calls(), 2)
  assert.equal(a.controller.active, false)
  assert.equal(a.values.get('href'), '#fullscreenEnter')
  assert.equal(a.resizes(), 0)
})

test('Older WebKit event path uses the browser state for entrance and exit', async () => {
  const a = setup({ prefixed: true })
  await a.controller.toggle()
  assert.equal(a.events.webkitFullscreenElement, a.root)
  assert.equal(a.controller.active, true)
  assert.equal(a.resizes(), 1)
  await a.controller.toggle()
  assert.equal(a.controller.active, false)
  assert.equal(a.events.webkitFullscreenElement, null)
  assert.equal(a.resizes(), 2)
})
test('Phone has five icon-only controls with accessible labels, plus native fullscreen and a separate settings dock', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const pad = html.match(/<div id="touch"[\s\S]*?<button id="action"/)![0]
  const buttons = [
    ...pad.matchAll(/<button data-pad="([^"]+)" aria-label="([^"]+)">\s*<svg[\s\S]*?<\/svg>\s*<\/button>/g),
  ]
  assert.equal(buttons.length, 5)
  assert.deepEqual(new Set(buttons.map((x) => x[1])), new Set(['brake', 'flip', 'shove', 'boost', 'ollie']))
  assert.match(html, /<button[^>]*\bid="fullscreen"[^>]*[\s\S]{0,400}#fullscreenEnter/)
  assert.match(html, /<div id="fullscreenNotice" role="status"/)
  assert.match(html, /<section id="mobileSettings" aria-label="Настройки игры"/)
})
