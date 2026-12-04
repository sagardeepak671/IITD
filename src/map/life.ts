import type { GroundHeight } from '../terrain/heightfield.ts'
import * as T from 'three'
import { polygons, type Campus } from '../data.ts'
import { polygonContains, projection } from '../geo.ts'

export function campusPedestrians(campus: Campus) {
  const local = projection(campus.origin).toLocal
  const solids=campus.buildings.flatMap(building=>polygons(building.geometry).map(poly=>poly.map(ring=>ring.map(local))))
  const segments = campus.paths.filter(path => path.walkable && path.highway === 'footway' && !path.bridge && !path.tunnel)
    .flatMap(path => path.points.slice(1).map((point,index) => {
      const [x,z]=local(path.points[index]), [endX,endZ]=local(point)
      const dx=endX-x,dz=endZ-z,length=Math.hypot(dx,dz)
      return {x,z,dx,dz,length}
    }))
    .filter(({x,z,dx,dz,length}) => length>14 && !Array.from({length:Math.ceil(length/2)+1},(_,i)=>{
      const t=i/Math.ceil(length/2)
      return solids.some(poly=>polygonContains([x+dx*t,z+dz*t],poly))
    }).some(Boolean))
    .sort((a,b)=>b.length-a.length).slice(0,22)
  const body=new T.InstancedMesh(new T.CapsuleGeometry(.21,.75,3,6),new T.MeshLambertMaterial(),segments.length)
  const head=new T.InstancedMesh(new T.SphereGeometry(.16,7,5),new T.MeshLambertMaterial({color:'#bc9b82'}),segments.length)
  const clothing=['#b05737','#62757b','#ece0b2','#69835e','#82748a']
  segments.forEach((_,i)=>body.setColorAt(i,new T.Color(clothing[i%clothing.length])))
  const transform=new T.Object3D()
  body.frustumCulled=head.frustumCulled=false
  return {
    body, head,
    update(time:number, ground: GroundHeight = ()=>0) {
      for (const [i,{x,z,dx,dz,length}] of segments.entries()) {
        const phase=((time*(.9+(i%4)*.14)+i*19)%((length-4)*2))/(length-4)
        const distance=2+(1-Math.abs(1-phase))*(length-4)
        const px=x+dx*distance/length,pz=z+dz*distance/length
        transform.position.set(px,ground([px,pz])+.98+Math.sin(time*10+i)*.027,pz)
        transform.updateMatrix()
        body.setMatrixAt(i,transform.matrix)
        transform.position.y+=.62
        transform.updateMatrix()
        head.setMatrixAt(i,transform.matrix)
      }
      body.instanceMatrix.needsUpdate=true
      head.instanceMatrix.needsUpdate=true
    }
  }
}
