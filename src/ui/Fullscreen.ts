// All of the game, including the map dialog, is inside the fullscreen target.
// Vendor events cover older WebKit versions that support non-video fullscreen.
type WebKitDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitFullscreenEnabled?: boolean
  webkitExitFullscreen?: () => void
}
type WebKitElement = HTMLElement & { webkitRequestFullscreen?: () => void }

const unavailable = 'Здесь полноэкранный режим недоступен. Играть можно в обычном окне.'
const denied = 'Браузер не разрешил полноэкранный режим. Можно продолжить в обычном окне.'
const cannotExit = 'Не удалось выйти. Нажми Esc или воспользуйся меню браузера.'

export function bindFullscreen(
  doc: WebKitDocument,
  button: HTMLButtonElement,
  notice: (message: string) => void,
  resized: () => void,
) {
  const root: WebKitElement = doc.documentElement
  const icon = button.querySelector('use')
  const full = () => doc.fullscreenElement ?? doc.webkitFullscreenElement
  let activeBefore = !!full()
  let pending = false
  let lastExit = -Infinity
  function render() {
    const active = !!full()
    button.setAttribute('aria-pressed', String(active))
    const label = active ? 'Выйти из полноэкранного режима' : 'На весь экран'
    button.setAttribute('aria-label', label)
    button.title = label
    icon?.setAttribute('href', active ? '#fullscreenExit' : '#fullscreenEnter')
    if (activeBefore !== active) {
      if (!active) lastExit = performance.now()
      activeBefore = active
      notice('')
      resized()
    }
  }
  doc.addEventListener('fullscreenchange', render)
  doc.addEventListener('webkitfullscreenchange', render)
  const error = () => notice(full() ? cannotExit : denied)
  doc.addEventListener('fullscreenerror', error)
  doc.addEventListener('webkitfullscreenerror', error)
  render()
  button.hidden = false
  return {
    get active() {
      return !!full()
    },
    // Some browser versions deliver Escape to the page around native exit.
    // Never swallow other hotkeys or prevent the browser's default exit.
    consumesEscape() {
      return !!full() || performance.now() - lastExit < 150
    },
    async toggle() {
      if (pending) return
      const exiting = full()
      pending = true
      try {
        if (exiting) {
          if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') await doc.exitFullscreen()
          else if (typeof doc.webkitExitFullscreen === 'function') doc.webkitExitFullscreen()
          else notice(cannotExit)
        } else if (typeof root.requestFullscreen === 'function') {
          // Must run directly in the user's click, before any asynchronous work.
          if (doc.fullscreenEnabled === false) notice(unavailable)
          else await root.requestFullscreen({ navigationUI: 'hide' })
        } else if (
          typeof root.webkitRequestFullscreen === 'function' &&
          doc.webkitFullscreenEnabled !== false
        ) {
          root.webkitRequestFullscreen()
        } else notice(unavailable)
      } catch {
        notice(exiting ? cannotExit : denied)
      } finally {
        pending = false
        // Promise settlements and change events differ in order by browser.
        // State always comes from the document, never from requested intent.
        render()
      }
    },
  }
}
