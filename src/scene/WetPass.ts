import * as T from 'three'
import { surfaceY } from '../world/Kentron'

// A small mirrored proxy pass. Independent of the main depth buffer: signs and
// windows still reflect when they leave the top of the first-person frustum.
export class WetPass {
  private target = new T.WebGLRenderTarget(320, 180, {
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    depthBuffer: true,
  })
  private size = new T.Vector2()
  private scene = new T.Scene()
  private root = new T.Group()
  private links: { proxy: T.Mesh; source: T.Mesh }[] = []
  private connect: () => void
  constructor(fixed: T.Group, moving: T.Group) {
    this.scene.background = new T.Color('#121a32')
    this.scene.fog = new T.FogExp2('#11192f', 0.021)
    this.scene.add(this.root)
    this.root.scale.y = -1
    const cache = new Map<T.Material, T.MeshBasicMaterial>()
    const seen = new WeakSet<T.Object3D>()
    const add = (source: T.Object3D, dynamic: boolean) => {
      if (!(source instanceof T.Mesh) || seen.has(source)) return
      seen.add(source)
      const mat = source.material as T.MeshStandardMaterial
      if (mat.userData.wet) {
        this.inject(mat)
        return
      }
      if (mat.transparent || (!mat.map && !mat.userData.power && !mat.userData.reflect)) return
      if (dynamic && !source.userData.reflect) return
      let proxyMat = cache.get(mat)
      if (!proxyMat) {
        proxyMat = new T.MeshBasicMaterial({
          color: mat.color,
          map: mat.map,
          toneMapped: false,
          alphaTest: mat.alphaTest,
        })
        cache.set(mat, proxyMat)
      }
      const proxy = source.clone(false) as T.Mesh
      proxy.material = proxyMat
      if (source.geometry.userData.outside && source.geometry.userData.distant)
        proxy.geometry = source.geometry.userData.distant
      if (source instanceof T.InstancedMesh) {
        ;(proxy as T.InstancedMesh).instanceMatrix = source.instanceMatrix
        proxy.frustumCulled = false
      }
      proxy.castShadow = false
      proxy.receiveShadow = false
      proxy.matrixAutoUpdate = false
      proxy.matrix.copy(source.matrixWorld)
      this.links.push({ proxy, source })
      this.root.add(proxy)
    }
    let rev = -1
    this.connect = () => {
      if (rev === fixed.userData.revision) return
      rev = fixed.userData.revision
      this.links = this.links.filter(({ proxy, source }) => {
        if (source.parent) return true
        this.root.remove(proxy)
        if (proxy instanceof T.InstancedMesh) proxy.dispose()
        return false
      })
      fixed.traverse((o) => add(o, false))
    }
    this.connect()
    moving.traverse((o) => add(o, true))
  }
  private inject(mat: T.MeshStandardMaterial) {
    const pavement = mat.userData.wet !== -1
    mat.customProgramCacheKey = () => (pavement ? 'wet-paving-v1' : 'wet-road-v1')
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.rainImage = { value: this.target.texture }
      shader.uniforms.rainSize = { value: this.size }
      shader.fragmentShader =
        'uniform sampler2D rainImage;\nuniform vec2 rainSize;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        vec2 uvRain = gl_FragCoord.xy / rainSize;
        vec3 pixelRain=texture2D( map, vMapUv ).rgb;
        float ripples=dot(pixelRain,vec3(.4,.35,.25)) - ${pavement ? '.068' : '.017'};
        float glossRain=1.-clamp(roughnessFactor,.02,1.);
        float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
        uvRain+=vec2(.018,.51)*clamp(ripples,-.058,.058)*(1.3-glossRain);
        vec2 blurRain=vec2(0.,.008*(1.-glossRain));
        vec3 reflectionRain=texture2D(rainImage,uvRain).rgb*.52
          +.24*(texture2D(rainImage,uvRain+blurRain).rgb+texture2D(rainImage,uvRain-blurRain).rgb);
        outgoingLight=outgoingLight*.88 + reflectionRain*(.2+glossRain*.73+grazing*.28)*${pavement ? '.27' : '.70'};
        #include <opaque_fragment>`,
        )
    }
  }
  resize(x: number, y: number, k: number) {
    this.size.set(x, y)
    this.target.setSize(
      Math.max(4, Math.ceil(x / (k === 2 ? 3 : 4))),
      Math.max(4, Math.ceil(y / (k === 2 ? 3 : 4))),
    )
  }
  render(web: T.WebGLRenderer, cam: T.Camera, moving: T.Group) {
    this.connect()
    const plane = surfaceY(cam.position.x, cam.position.z)
    this.root.position.y = 2 * plane
    moving.updateMatrixWorld()
    for (const { proxy, source } of this.links) {
      proxy.visible =
        source.visible &&
        !!source.parent?.visible &&
        (source instanceof T.InstancedMesh || source.matrixWorld.elements[13] > plane + 0.2)
      if (proxy instanceof T.InstancedMesh && source instanceof T.InstancedMesh) proxy.count = source.count
      proxy.matrix.copy(source.matrixWorld)
      proxy.matrixWorldNeedsUpdate = true
    }
    const old = web.getRenderTarget()
    web.setRenderTarget(this.target)
    web.render(this.scene, cam)
    web.setRenderTarget(old)
  }
}
