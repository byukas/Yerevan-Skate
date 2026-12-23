import type { CameraRig } from './CameraRig'

type AimDrag = {
  begin(): boolean
  move(dx: number, dy: number): void
  end(): void
}
type DragKind = 'orbit' | 'look' | 'steer' | 'touch'

// Resolve the current play canvas for every new drag: WebGL failure replaces it.
// Only the scene can start a drag. The atlas, menus and HUD own their inputs.
export function bindCameraPointer(
  events: Document,
  camera: CameraRig,
  scene: () => HTMLCanvasElement | undefined,
  canDrag = () => true,
  steer?: AimDrag,
  touch?: AimDrag,
) {
  let drag:
    | { id: number; canvas: HTMLCanvasElement; x: number; y: number; kind: DragKind; mask: number }
    | undefined

  function stop(immediate: boolean) {
    const old = drag
    drag = undefined
    if (old) {
      if (old.kind === 'steer') steer?.end()
      if (old.kind === 'touch') touch?.end()
      if (old.canvas.hasPointerCapture(old.id)) old.canvas.releasePointerCapture(old.id)
      old.canvas.style.cursor = ''
    }
    if (immediate || old?.kind === 'look') camera.releaseLook(immediate)
  }

  events.addEventListener('pointerdown', (e) => {
    const canvas = scene()
    if (!canvas || e.target !== canvas || drag || !canDrag()) return
    let kind: DragKind
    if (camera.orbit && (e.button === 0 || e.button === 2)) kind = 'orbit'
    else if (e.pointerType === 'touch' && touch?.begin()) kind = 'touch'
    else if (e.pointerType === 'mouse' && e.button === 0 && steer) {
      if (!steer.begin()) return
      kind = 'steer'
    } else if (e.pointerType === 'mouse' && (e.button === 0 || e.button === 2)) kind = 'look'
    else return
    const mask = e.pointerType === 'mouse' ? (e.button === 2 ? 2 : 1) : 0
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, canvas, x: e.clientX, y: e.clientY, kind, mask }
    if (mask) canvas.style.cursor = 'grabbing'
    e.preventDefault()
  })
  events.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return
    if (drag.canvas !== scene() || camera.orbit !== (drag.kind === 'orbit')) return stop(true)
    if (drag.mask && !(e.buttons & drag.mask)) return stop(false)
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    drag.x = e.clientX
    drag.y = e.clientY
    if (drag.kind === 'orbit') camera.drag(dx, dy)
    else if (drag.kind === 'steer') steer!.move(dx, dy)
    else if (drag.kind === 'touch') touch!.move(dx, dy)
    else camera.lookAround(dx, dy)
  })
  // pointerup fires only when the last mouse button is released. If the other
  // button is still pressed, end the drag when its own button goes up.
  events.addEventListener('mouseup', (e) => {
    if (drag?.mask && !(e.buttons & drag.mask)) stop(false)
  })
  const end = (e: PointerEvent) => {
    if (drag?.id === e.pointerId) stop(e.type !== 'pointerup')
  }
  events.addEventListener('pointerup', end)
  events.addEventListener('pointercancel', end)
  events.addEventListener('lostpointercapture', end)
  events.addEventListener('contextmenu', (e) => {
    if (e.button === 2 && e.target === scene() && (!e.pointerType || e.pointerType === 'mouse'))
      e.preventDefault()
  })
  return () => stop(true)
}
