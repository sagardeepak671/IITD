import { drape } from '../terrain/geometry.ts'
import type { Heightfield } from '../terrain/heightfield.ts'
import * as T from 'three'
import { polygons, type Campus, type Point } from '../data.ts'
import { bounds, projection } from '../geo.ts'

export function addContactShading(scene:T.Scene, campus:Campus, trees:Point[], terrain?:Heightfield) {
  const project = projection(campus.origin)
  const footprints = campus.buildings.flatMap(building =>
    polygons(building.geometry).map(polygon=>polygon.map(ring=>ring.map(project.toLocal))))
  const outline = polygons(campus.campusBoundary).flatMap(p=>p[0].map(project.toLocal))
  const { minX,minZ,width,depth,center } = bounds(outline)
  const size = 1536
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const paint = (point:Point):Point => [(point[0]-minX)/width*size,(point[1]-minZ)/depth*size]
  ctx.strokeStyle = 'rgba(17,29,20,.29)'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 4
  ctx.shadowColor = 'rgba(18,30,20,.5)'
  ctx.shadowBlur = 4
  for (const polygon of footprints) {
    ctx.beginPath()
    for (const ring of polygon) {
      let first = true
      for (const point of ring) {
        const [x,y] = paint(point)
        if(first) ctx.moveTo(x,y)
        else ctx.lineTo(x,y)
        first=false
      }
      ctx.closePath()
    }
    ctx.stroke()
  }
  ctx.shadowBlur=0
  for (const point of trees) {
    const [x,y] = paint(point)
    const radius = 6
    const falloff = ctx.createRadialGradient(x,y,0,x,y,radius)
    falloff.addColorStop(0,'rgba(14,24,16,.36)')
    falloff.addColorStop(.6,'rgba(14,24,16,.15)')
    falloff.addColorStop(1,'rgba(14,24,16,0)')
    ctx.fillStyle=falloff
    ctx.fillRect(x-radius,y-radius,radius*2,radius*2)
  }
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace=T.SRGBColorSpace
  const mat = new T.MeshBasicMaterial({map:texture, transparent:true, opacity:.8, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1})
  let geometry: T.BufferGeometry = new T.PlaneGeometry(width,depth).rotateX(-Math.PI/2)
  if (terrain) {
    geometry.translate(center[0],.105,center[1])
    geometry = drape(geometry,terrain)
    const pos = geometry.getAttribute('position')
    const uv = new Float32Array(pos.count*2)
    for(let i=0;i<pos.count;i++) {
      uv[2*i] = (pos.getX(i)-minX)/width
      uv[2*i+1] = 1-(pos.getZ(i)-minZ)/depth
    }
    geometry.setAttribute('uv',new T.BufferAttribute(uv,2))
  }
  const plane = new T.Mesh(geometry,mat)
  if (!terrain) plane.position.set(center[0],.35,center[1])
  scene.add(plane)
  return { material:mat, dispose:()=>texture.dispose() }
}
