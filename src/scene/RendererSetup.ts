import * as T from 'three'
import { surfaceY, nearby, type Decor } from '../world/Kentron'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { WetPass } from './WetPass'
import { Software } from './Software'
import { daylightSky, SunlitMaterials } from './Daylight'
export const levels = ['Авто', 'Спорт', 'Кино']
export class RendererSetup {
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(64, 1, 0.106, 210)
  private rain?: WetPass
  private web?: T.WebGLRenderer
  private post?: EffectComposer
  private cpu?: Software
  private fixed!: T.Group
  private dynamic!: T.Group
  private title = false
  private crisp = true
  private lastMotion = 0
  private lastEye = new T.Vector3()
  private stableSince = 0
  private step = 1
  private sum = 0
  private elapsed = 0
  private lastSize = 0
  private light = new SunlitMaterials()
  private sky = daylightSky()
  private hemi = new T.HemisphereLight(0xbccaff, 0x925d87, 1.36)
  private lightRev = -1
  day = false
  private sun = new T.DirectionalLight(0xa5bbff, 1.22)
  private lights: T.PointLight[] = []
  private focusX = Infinity
  private focusZ = Infinity
  private lamps: Decor[] = []
  private fallback = false
  ready = false
  mode = 0
  fps = 0
  ms95 = 0
  draws = 0
  private frames: number[] = []
  get cost() {
    const cpu = this.cpu
    return cpu
      ? '\nПодача ' +
          cpu.staging.toFixed(1) +
          ' · 3D ' +
          cpu.shade.toFixed(1) +
          ' · вывод ' +
          cpu.blit.toFixed(1) +
          ' мс'
      : ''
  }
  get backend() {
    return this.web ? 'WebGL 2' : 'CPU · WASM'
  }
  get bloom() {
    return this.mode === 2 || (this.mode === 0 && this.step >= 1)
  }
  get dimensions() {
    return this.cpu
      ? this.cpu.width + '×' + this.cpu.height + (this.cpu.fine ? ' · текст 2×' : '')
      : this.canvas.width + '×' + this.canvas.height
  }
  constructor(public canvas: HTMLCanvasElement) {
    this.scene.background = new T.Color('#10182d')
    this.scene.fog = new T.FogExp2('#0e132c', 0.014)
    this.scene.add(this.hemi, this.sun, this.sun.target, this.sky)
    this.sun.position.set(22, 45, 16)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.035
    Object.assign(this.sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 0.1, far: 92 })
    for (const color of [0xffaa55, 0xffaa55, 0x52faff, 0xff55b6]) {
      const light = new T.PointLight(color, 78, 15, 2)
      this.lights.push(light)
      this.scene.add(light)
    }
  }
  setDay(day: boolean) {
    if (this.day === day) return
    this.day = day
    this.interrupt()
    this.hemi.color.setHex(day ? 0xd1e8ff : 0xbccaff)
    this.hemi.groundColor.setHex(day ? 0xffe4c4 : 0x925d87)
    this.hemi.intensity = day ? 1.94 : 1.36
    this.sun.color.setHex(day ? 0xfff0d1 : 0xa5bbff)
    this.sun.intensity = day ? 3.83 : 1.22
    const extent = day ? 32 : 16
    Object.assign(this.sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.scene.fog = new T.FogExp2(day ? 0xd3e5f0 : 0x0e132c, day ? 0.0108 : 0.014)
    ;(this.scene.background as T.Color).setHex(day ? 0x9bc4ed : 0x10182d)
    this.sky.visible = day
    if (this.web) this.web.toneMappingExposure = day ? 1.03 : 1.1
    for (const lamp of this.lights) lamp.intensity = 0
    this.focusX = this.focusZ = Infinity
    this.light.apply(this.fixed, this.dynamic, day)
    this.lightRev = this.fixed.userData.revision
  }
  async init(fixed: T.Group, dynamic: T.Group) {
    this.fixed = fixed
    this.dynamic = dynamic
    this.scene.add(fixed, dynamic)
    try {
      const gl = this.canvas.getContext('webgl2', {
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
      })
      if (gl) {
        const web = (this.web = new T.WebGLRenderer({
          canvas: this.canvas,
          context: gl,
          antialias: false,
          alpha: false,
        }))
        web.outputColorSpace = T.SRGBColorSpace
        web.toneMapping = T.ACESFilmicToneMapping
        web.toneMappingExposure = 1.1
        web.shadowMap.enabled = true
        web.shadowMap.type = T.PCFSoftShadowMap
        this.canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault()
          void this.switch()
        })
        web.debug.onShaderError = () => {
          this.fallback = true
        }
        if (gl.getExtension('EXT_color_buffer_float')) {
          this.post = new EffectComposer(web)
          this.post.addPass(new RenderPass(this.scene, this.camera))
          this.post.addPass(new UnrealBloomPass(new T.Vector2(700, 400), 0.29, 0.4, 0.96))
          this.post.addPass(new OutputPass())
        }
        this.rain = new WetPass(fixed, dynamic)
        this.ready = true
        this.resize()
        return
      }
    } catch {}
    await this.switch()
  }
  private async switch() {
    if (this.cpu) return
    this.ready = false
    this.web = undefined
    const cv = document.createElement('canvas')
    cv.id = this.canvas.id
    this.canvas.replaceWith(cv)
    this.canvas = cv
    const engine = (this.cpu = new Software(cv))
    await engine.boot(this.fixed)
    this.step = 1
    this.resize()
    this.ready = true
  }
  showcase(title: boolean) {
    if (this.title === title) return
    this.title = title
    if (!title && !this.web) this.step = 0
    this.lastSize = performance.now()
    if (this.ready) this.resize()
  }
  interrupt() {
    this.sum = 0
    this.elapsed = 0
    this.frames.length = 0
  }
  cycle() {
    this.interrupt()
    this.mode = (this.mode + 1) % 3
    this.step = 1
    this.lastSize = 0
    this.resize()
  }
  resize() {
    const w = this.canvas.clientWidth || innerWidth,
      h = this.canvas.clientHeight || innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    const k = this.mode === 2 ? 2 : this.mode === 1 ? 0 : this.step
    const pixels = this.web
      ? [610000, 1270000, 2880000][k]
      : this.title && !this.mode
        ? 436000
        : [185600, 296000, 806400][k]
    const scale = Math.min(devicePixelRatio || 1, 2, Math.sqrt(pixels / (w * h)))
    const x = Math.max(4, 4 * Math.floor((w * scale) / 4)),
      y = Math.max(4, 4 * Math.floor((h * scale) / 4))
    if (this.web) {
      this.web.setPixelRatio(1)
      this.web.setSize(x, y, false)
      this.post?.setSize(x, y)
      this.rain?.resize(x, y, k)
      this.web.shadowMap.enabled = !!k
    } else if (this.ready || this.cpu) this.cpu?.resize(x, y, this.mode !== 1 && (this.title || this.crisp))
  }
  render(t: number) {
    if (!this.ready) return
    let prev = this.elapsed
    this.elapsed = t
    const delta = t - prev
    if (prev && delta > 0 && delta < 550) {
      this.sum += delta
      this.frames.push(delta)
      if (this.sum > 1200) {
        this.fps = Math.round((this.frames.length * 1000) / this.sum)
        this.frames.sort((a, b) => a - b)
        this.ms95 = Math.round(this.frames[Math.floor(this.frames.length * 0.95)])
        if (!(this.title && this.cpu) && !this.mode && t - this.lastSize > (this.step === 0 ? 12000 : 3600)) {
          const q = this.step
          if (this.fps < 48 && this.step > 0) this.step--
          else if (this.fps >= 59 && this.ms95 <= 19 && this.step < 1) this.step++
          if (q !== this.step) {
            this.resize()
            this.lastSize = t
          }
        }
        this.sum = 0
        this.frames.length = 0
      }
    }
    if (this.day && this.lightRev !== this.fixed.userData.revision) {
      this.light.apply(this.fixed, this.dynamic, true)
      this.lightRev = this.fixed.userData.revision
    }
    if (this.cpu) {
      // Preserve the same 3D signs on slow processors. In Auto, release
      // only the optional lettering pass on sustained motion under load.
      // Restore it once still or cruising with substantial time to spare.
      const c = this.cpu
      if (this.mode === 0 && !this.title) {
        const moving =
          delta > 0 &&
          delta < 480 &&
          this.lastEye.distanceToSquared(this.camera.position) > (delta * 0.003) ** 2
        if (moving) this.lastMotion = t
        const cost = c.staging + c.shade + c.blit
        if (cost > 14) this.stableSince = t
        if (this.crisp && moving && cost > 24) {
          this.crisp = false
          this.resize()
        } else if (!this.crisp && (t - this.lastMotion > 780 || t - this.stableSince > 4500)) {
          this.crisp = true
          this.resize()
        }
      }
      this.lastEye.copy(this.camera.position)
      this.draws = this.cpu.render(this.dynamic, this.camera, this.bloom && !this.day, this.day)
      return
    }
    try {
      const c = this.camera.position
      const h = surfaceY(c.x, c.z)
      this.sun.target.position.set(c.x, h, c.z)
      if (this.day) {
        const v = this.camera.matrixWorldInverse.elements
        const offset = Math.max(0, c.y - h),
          ahead = Math.min(offset > 6 ? 124 : 7, offset / Math.max(0.15, v[6]))
        const x = c.x - ahead * v[2],
          z = c.z - ahead * v[10],
          floor = surfaceY(x, z)
        this.sun.target.position.set(x, floor, z)
        this.sun.position.set(x + 30.96, floor + 43, z + 18.06)
        this.sky.position.copy(c)
      } else this.sun.position.set(c.x + 21, h + 43, c.z + 13)
      if (!this.day && (c.x - this.focusX) ** 2 + (c.z - this.focusZ) ** 2 > 7 ** 2) {
        this.focusX = c.x
        this.focusZ = c.z
        this.lamps = []
        nearby(c.x, c.z, 31, (q) => this.lamps.push(...q.lights))
        this.lamps.sort(([x, z], [u, v]) => (x - c.x) ** 2 + (z - c.z) ** 2 - (u - c.x) ** 2 - (v - c.z) ** 2)
        for (let i = 0; i < this.lights.length; i++) {
          const light = this.lights[i],
            l = this.lamps[i]
          if (l) {
            const [x, z] = l
            light.intensity = i < 2 ? 77 : 30
            light.position.set(x, surfaceY(x, z) + 4.3, z)
          } else light.intensity = 0
        }
      }
      if (!this.day) this.rain?.render(this.web!, this.camera, this.dynamic)
      if (this.post && this.bloom && !this.day) this.post.render()
      else this.web!.render(this.scene, this.camera)
      this.draws = this.web!.info.render.calls
      if (this.fallback) void this.switch()
    } catch {
      void this.switch()
    }
  }
}
