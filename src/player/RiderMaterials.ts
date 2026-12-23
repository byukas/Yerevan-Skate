import * as T from 'three'
import { sheet, tex, type Pen } from '../world/TextureFactory'

// Small UV skins use the existing skater meshes, including in the CPU fallback.
function cloth(color: string, detail: (c: Pen) => void) {
  const c = sheet(256, 128)
  c.fillStyle = color
  c.fillRect(0, 0, 256, 128)
  const g = c.createLinearGradient(0, 0, 0, 128)
  g.addColorStop(0, '#fce5c055')
  g.addColorStop(0.47, '#d0dafe00')
  g.addColorStop(1, '#09214169')
  c.fillStyle = g
  c.fillRect(0, 0, 256, 128)
  detail(c)
  return new T.MeshStandardMaterial({ map: tex(c), roughness: 0.91 })
}
export function riderMaterials() {
  return {
    knit: cloth('#ff742f', (c) => {
      for (let i = 0; i < 256; i += 8) {
        c.fillStyle = '#73241454'
        c.fillRect(i, 0, 2.7, 128)
        c.fillStyle = '#ffd49b55'
        c.fillRect(i + 3, 0, 2.4, 128)
      }
    }),
    ripstop: cloth('#20c3bc', (c) => {
      for (let i = 0; i < 256; i += 8) {
        c.fillStyle = '#08174727'
        c.fillRect(i, 0, 1, 128)
        c.fillRect(0, i, 256, 1)
      }
      c.fillStyle = '#117b88'
      c.fillRect(0, 91, 256, 37)
      c.fillStyle = '#c6ebdb'
      c.fillRect(0, 90, 256, 5)
      c.fillStyle = '#102f4b'
      c.fillRect(0, 97, 256, 4)
      c.fillRect(0, 116, 256, 12)
    }),
    pouch: cloth('#233857', (c) => {
      c.strokeStyle = '#71819d'
      c.lineWidth = 3
      c.setLineDash([6, 4])
      c.strokeRect(6, 8, 244, 112)
      c.fillStyle = '#0b1930'
      c.fillRect(0, 17, 256, 6)
      c.fillStyle = '#28314f'
      c.fillRect(0, 98, 256, 26)
    }),
    // Two peaks on the outward (+Z, U=.25) side of the pack's round flap.
    badge: cloth('#0e1d37', (c) => {
      c.fillStyle = '#ff913d'
      c.beginPath()
      c.arc(76, 46, 10, 0, 2 * Math.PI)
      c.fill()
      c.beginPath()
      c.moveTo(40, 75)
      c.lineTo(57, 43)
      c.lineTo(76, 75)
      c.moveTo(69, 63)
      c.lineTo(78, 55)
      c.lineTo(90, 75)
      c.lineWidth = 5
      c.strokeStyle = '#e7e8d5'
      c.stroke()
      c.fillStyle = '#40d6c5'
      c.fillRect(44, 81, 43, 5)
    }),
  }
}
