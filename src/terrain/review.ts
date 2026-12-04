import * as T from 'three'
import { terrainGeometry } from './geometry.ts'
import type { Heightfield } from './heightfield.ts'

/** A map-only visualization drawn over the same triangles used for terrain picking. */
export function terrainReview(terrain: Heightfield) {
  const geometry = terrainGeometry(terrain)
  const position = geometry.getAttribute('position'), index = geometry.index!
  const normal = geometry.getAttribute('normal')
  const colors = new Float32Array(position.count*3)
  const light = new T.Vector3(-.57,.67,-.48).normalize()
  for (let i=0;i<position.count;i++) {
    const dot=normal.getX(i)*light.x+normal.getY(i)*light.y+normal.getZ(i)*light.z
    const tone=T.MathUtils.clamp(.30+dot*.57,.18,.9)
    colors.set([tone*.89,tone,tone*.92],i*3)
  }
  geometry.setAttribute('color',new T.BufferAttribute(colors,3))
  geometry.translate(0,.12,0)
  const shade = new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.31,depthWrite:false}))
  const lines:number[] = []
  for (let i=0;i<index.count;i+=3) {
    const triangle = [index.getX(i),index.getX(i+1),index.getX(i+2)]
    const heights = triangle.map(j=>position.getY(j)-.12+terrain.data.baseM)
    const low = Math.min(...heights), high = Math.max(...heights)
    for(let level=Math.ceil(low/5)*5;level<high;level+=5) {
      const intersections:number[] = []
      for(let a=0;a<3;a++) {
        const b=(a+1)%3, ya=heights[a], yb=heights[b]
        if ((ya<level)===(yb<level)) continue
        const t=(level-ya)/(yb-ya)
        const p=triangle[a], q=triangle[b]
        intersections.push(T.MathUtils.lerp(position.getX(p),position.getX(q),t),level-terrain.data.baseM+.14,
          T.MathUtils.lerp(position.getZ(p),position.getZ(q),t))
      }
      if(intersections.length===6) lines.push(...intersections)
    }
  }
  const contour = new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(lines,3))
  const contours = new T.LineSegments(contour,new T.LineBasicMaterial({color:'#384d35',transparent:true,opacity:.56,depthWrite:false}))
  shade.renderOrder=1
  contours.renderOrder=2
  const group = new T.Group()
  group.add(shade,contours)
  return group
}

export type ReviewLayers = { mapped:boolean; vegetation:boolean; barriers:boolean; relief:boolean }
