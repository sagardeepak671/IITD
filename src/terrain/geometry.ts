import * as T from 'three'
import type { Point } from '../data.ts'
import type { Heightfield } from './heightfield.ts'

export function terrainGeometry(terrain: Heightfield) {
  const {west,north,spacing,columns,rows} = terrain.data
  const positions = new Float32Array(rows*columns*3)
  const indices = new Uint32Array((rows-1)*(columns-1)*6)
  let i = 0, j = 0
  for (let z=0;z<rows;z++) for (let x=0;x<columns;x++) {
    positions[i++] = west+x*spacing
    positions[i++] = terrain.node(z,x)
    positions[i++] = north+z*spacing
    const n = z*columns+x
    if (z<rows-1 && x<columns-1) {
      indices.set([n,n+columns,n+1,n+1,n+columns,n+columns+1],j)
      j += 6
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(positions,3))
  geometry.setIndex(new T.BufferAttribute(indices,1))
  geometry.computeVertexNormals()
  return geometry
}

type Edge = (p:Point)=>number
function clip(poly: Point[], edge: Edge) {
  if (!poly.length) return poly
  const output: Point[] = []
  let prior=poly.at(-1)!, before=edge(prior)
  for(const point of poly) {
    const after=edge(point)
    if ((before<0)!==(after<0)) {
      const t=before/(before-after)
      output.push([prior[0]+(point[0]-prior[0])*t,prior[1]+(point[1]-prior[1])*t])
    }
    if (after>=0) output.push(point)
    prior=point
    before=after
  }
  return output
}

/** Split every overlay against the same cell boundaries and diagonals as the physical mesh. */
export function drape(source: T.BufferGeometry, terrain: Heightfield) {
  const pos = source.getAttribute('position'), index = source.index
  const {west,north,spacing,columns,rows} = terrain.data
  const points:number[] = []
  const put=(p:Point,y:number)=>points.push(p[0],terrain.at(p)+y,p[1])
  const emit=(polygon:Point[],y:number)=>{
    for(let i=1;i<polygon.length-1;i++) {
      const [a,b,c]=[polygon[0],polygon[i],polygon[i+1]]
      const area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
      if(Math.abs(area)<1e-8)continue
      put(a,y); put(b,y); put(c,y)
    }
  }
  for(let i=0;i<(index?.count ?? pos.count);i+=3) {
    const ids = [index?.getX(i)??i,index?.getX(i+1)??i+1,index?.getX(i+2)??i+2]
    const triangle:Point[]=ids.map(j=>[pos.getX(j),pos.getZ(j)])
    const xs=triangle.map(p=>p[0]), zs=triangle.map(p=>p[1])
    const firstX=Math.max(0,Math.floor((Math.min(...xs)-west)/spacing))
    const lastX=Math.min(columns-2,Math.floor((Math.max(...xs)-west)/spacing))
    const firstZ=Math.max(0,Math.floor((Math.min(...zs)-north)/spacing))
    const lastZ=Math.min(rows-2,Math.floor((Math.max(...zs)-north)/spacing))
    const y=pos.getY(ids[0])
    for(let z=firstZ;z<=lastZ;z++) {
      const top=north+z*spacing
      const strip=clip(clip(triangle,p=>p[1]-top),p=>top+spacing-p[1])
      if (strip.length<3) continue
      const sx=strip.map(p=>p[0])
      const lo=Math.max(firstX,Math.floor((Math.min(...sx)-west)/spacing))
      const hi=Math.min(lastX,Math.floor((Math.max(...sx)-west)/spacing))
      for(let x=lo;x<=hi;x++) {
        const left=west+x*spacing, diagonal=left+top+spacing
        const cell=clip(clip(strip,p=>p[0]-left),p=>left+spacing-p[0])
        if(cell.length<3)continue
        emit(clip(cell,p=>diagonal-p[0]-p[1]),y)
        emit(clip(cell,p=>p[0]+p[1]-diagonal),y)
      }
    }
  }
  source.dispose()
  return new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(points,3))
}
