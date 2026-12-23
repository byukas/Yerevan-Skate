import * as T from 'three'
import { sheet, tex, type Pen } from '../world/TextureFactory'

// Independent daylight skins: do not draw on the night maps. These are cached
// per source material, not duplicated for every building or streamed sector.
function skyWindows(c: Pen, style: number) {
  const cols = [5, 4, 6][style],
    w = [55, 71, 57][style]
  const panes = style === 1 ? 3 : 2
  for (let y = 19; y < c.canvas.height; y += 112)
    for (let i = 0; i < cols; i++) {
      const x = ((i + 0.5) * 512) / cols - w / 2
      const seed = (i * 37 + Math.floor(y / 112) * 71 + style * 5) % 13
      const grad = c.createLinearGradient(x, y, x + 8, y + 74)
      grad.addColorStop(0, seed < 4 ? '#485c6f' : '#7190a7')
      grad.addColorStop(0.27, seed < 4 ? '#657b86' : '#9baebb')
      grad.addColorStop(0.33, seed < 6 ? '#454c61' : '#313f4f')
      grad.addColorStop(1, '#233446')
      c.fillStyle = '#312737'
      c.fillRect(x - 2, y - 2, w + 4, 78)
      c.fillStyle = grad
      c.fillRect(x, y, w, 74)
      c.fillStyle = '#fff8e6a0'
      if (seed === 1 || seed === 7) c.fillRect(x, y, w, 12 + seed * 4)
      if (seed === 2 || seed === 10) c.fillRect(x, y, w * 0.75, 74)
      c.fillStyle = '#f6eee266'
      if (seed % 3 === 0) for (let k = 0; k < 7; k++) c.fillRect(x, y + k * 4, w, 2)
      c.fillStyle = '#fff6e631'
      c.beginPath()
      c.moveTo(x + w * 0.5, y)
      c.lineTo(x + w * 0.95, y)
      c.lineTo(x + w * 0.52, y + 74)
      c.lineTo(x + w * 0.08, y + 74)
      c.fill()
      c.fillStyle = '#27303b'
      c.fillRect(x, y + 31, w, 4)
      for (let k = 1; k < panes; k++) c.fillRect(x + (w * k) / panes - 1.5, y, 3, 74)
      if (style === 2) for (let k = 1; k <= 3; k++) c.fillRect(x, y + k * 17, w, 1.5)
      c.fillStyle = '#f5e2c8af'
      c.fillRect(x - 2, y + 74, w + 4, 2)
      c.fillStyle = '#18203365'
      c.fillRect(x, y, w, 6)
      // A varied reflected skyline rather than a repeated painted AC.
      c.fillStyle = '#14192d27'
      for (let j = 0; j < 5; j++) {
        const h = 22 + ((j * 7 + seed * 5) % 30)
        c.fillRect(x + (j * w) / 5, y + 74 - h, w / 5, h)
      }
      c.fillStyle = '#171a2957'
      c.fillRect(x, y, 4, 74)
      c.fillStyle = '#e8dece44'
      c.fillRect(x + 4, y, 1, 74)
      if (seed === 0 || seed === 5 || seed === 8) {
        for (const dx of [4, 9, w - 14, w - 9]) {
          c.fillStyle = seed === 0 ? '#bfd4e27a' : '#f0dcc683'
          c.fillRect(x + dx, y, 4, 73)
          c.fillStyle = '#241d2e44'
          c.fillRect(x + dx + 4, y, 1, 73)
        }
      }
    }
}
function skin(source: T.MeshStandardMaterial) {
  const { skin, wet, style } = source.userData
  if (!(skin === 'facade' || skin === 'crown' || skin === 'glass' || wet === -1 || wet === -2))
    return source.map
  const original = source.map!.image as HTMLCanvasElement
  const c = sheet(original.width, original.height)
  c.drawImage(original, 0, 0)
  const pixels = c.getImageData(0, 0, original.width, original.height),
    v = pixels.data
  // Keep existing painted joints, asphalt grain and silhouettes. Map the night
  // room interiors to recessed panes looking at a pale sky and opposite wall.
  const curve =
    skin === 'facade'
      ? [
          [1.17, 1.15, 1.08, 47, 34, 29],
          [1.22, 1.17, 1.05, 58, 44, 32],
          [1.19, 1.17, 1.12, 34, 33, 28],
        ][style]
      : skin === 'crown'
        ? [0.94, 1.24, 0.9, 9, 14, 3]
        : skin === 'glass'
          ? [1.08, 1.07, 1.11, 8, 16, 21]
          : wet === -1
            ? [1.06, 1.04, 1, 65, 67, 65]
            : [1.38, 1.28, 1.07, 58, 54, 47]
  for (let i = 0; i < v.length; i += 4) {
    v[i] = v[i] * curve[0] + curve[3]
    v[i + 1] = v[i + 1] * curve[1] + curve[4]
    v[i + 2] = v[i + 2] * curve[2] + curve[5]
  }
  c.putImageData(pixels, 0, 0)
  if (skin === 'facade') skyWindows(c, style)
  return tex(c)
}

export class SunlitMaterials {
  private day = new WeakMap<T.Material, T.Material>()
  private night = new WeakMap<T.Material, T.Material>()
  private casts = new WeakMap<T.Mesh, boolean>()
  private midday(m: T.Material): T.Material {
    let cached = this.day.get(m)
    if (cached) return cached
    const { fx, wet, skin: kind } = m.userData
    if (!fx && m instanceof T.MeshStandardMaterial && !m.map && !m.userData.power && !m.emissiveIntensity)
      return m
    if (fx) {
      // Keep contact shadows. Light cones, glowing puddles and headlight washes
      // are physically absent, not merely rendered in a paler colour.
      const basic = m.clone()
      basic.visible = fx === 3 || fx === 6
      basic.opacity = fx === 6 ? 0.97 : basic.opacity * 0.72
      basic.userData.power = basic.opacity
      cached = basic
    } else if (m instanceof T.MeshStandardMaterial) {
      const v = m.clone()
      if (m.map) v.map = skin(m)
      v.emissiveIntensity = kind === 'retail' ? 0.08 : 0
      v.emissiveMap = null
      v.userData.power = 0
      if (kind === 'facade') {
        v.bumpMap = null
        v.roughness = 0.9
      }
      if (wet) {
        v.roughnessMap = null
        v.roughness = 0.92
        v.metalness = 0.01
        v.bumpScale = 0.012
      } else if (m.userData.power > 0) {
        // Switch off the incandescent lamps and car lights, not the coloured
        // markings on rideable ledges.
        if (m.color.getHex() === 0xffaa55) v.color.setHex(0xd9d7cc)
        else if (m.color.getHex() === 0xffefca) v.color.setHex(0xc8d5dc)
        else if (m.color.getHex() === 0xff2928) v.color.setHex(0xa92124)
        else if (m.color.getHex() === 0xffbe73) v.color.setHex(0x54798c)
        else v.color.multiplyScalar(0.78)
      }
      cached = v
    } else cached = m
    this.day.set(m, cached)
    this.night.set(cached, m)
    return cached
  }
  private mesh = (o: T.Object3D, light: boolean) => {
    if (o.userData.signal) return
    if (o instanceof T.Mesh) {
      const m = this.night.get(o.material) || (o.material as T.Material)
      if (!this.casts.has(o)) this.casts.set(o, o.castShadow)
      const kind = m.userData.skin
      const cast =
        kind === 'facade' || kind === 'retail' || kind === 'crown' || kind === 'glass' || kind === 'vehicle'
      o.castShadow = !!this.casts.get(o) || (light && (cast || !!o.userData.sunCast))
      o.material = light ? this.midday(m) : m
    }
    for (const c of o.children) this.mesh(c, light)
  }
  apply(fixed: T.Group, dynamic: T.Group, day: boolean) {
    this.mesh(fixed, day)
    this.mesh(dynamic, day)
    // Invalidate the software command cache once for both the switch and
    // future page additions. No lighting edits touch the player's state.
    fixed.userData.revision = (fixed.userData.revision || 0) + 1
  }
}

// Clear midday sky with an angular solar disc and a pale horizon. A camera-
// centred shell avoids parallax and has no effect on depth or cast shadows.
export function daylightSky() {
  const mesh = new T.Mesh(
    new T.SphereGeometry(182, 24, 12),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      vertexShader: `
 varying vec3 viewRay;
 void main(){viewRay=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: `
 varying vec3 viewRay;
 void main(){
    vec3 ray=normalize(viewRay);
    vec3 sun=normalize(vec3(.72,1.,.42));
    float height=smoothstep(-.04,.68,ray.y);
    float s=max(0.,dot(ray,sun));
    vec3 blue=mix(vec3(.76,.86,.93),vec3(.068,.334,.755),height);
    vec3 halo=vec3(1.,.81,.54)*(.4*pow(s,30.) +.72*pow(s,660.)+1.1*smoothstep(.9994,.9996,s));
    gl_FragColor=vec4(blue+halo,1.);
    #include <colorspace_fragment>
 }`,
    }),
  )
  mesh.renderOrder = -1000
  mesh.frustumCulled = false
  mesh.visible = false
  return mesh
}
