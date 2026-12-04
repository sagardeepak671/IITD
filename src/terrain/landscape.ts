import { isPoint, polygons, type Campus, type Point } from '../data.ts'
import { contains, distance, lerp, nearestOnSegment, projection } from '../geo.ts'

const kinds = ['tree','tree_row','wall','fence','hedge','retaining_wall','bollard','bench','waste_basket','bicycle_parking','fountain','street_lamp','crossing','bus_stop','steps'] as const
type Kind = typeof kinds[number]
export type Feature = {id:string; kind:Kind; coordinates:Point[]; confidence:'mapped'; source:'osm'; snapshot:string; tags:Record<string,string>}
export function loadLandscape(value: unknown, campus: Campus) {
  const data = value as {version?:number;boundaryId?:string;features?:Feature[]} | null
  if (data?.version!==1 || data.boundaryId!==campus.boundaryId || !Array.isArray(data.features)) throw new Error('Invalid landscape layer')
  const seen = new Set<string>()
  const boundary = polygons(campus.campusBoundary).map(p=>p[0])
  const inBounds = (point:Point) => contains(campus.campusBoundary,point) || boundary.some(r=>r.some((p,i)=>i>0 && nearestOnSegment(point,r[i-1],p).gap<1e-9))
  for (const f of data.features) {
    if (!f || !/^(node|way)\/\d+$/.test(f.id) || seen.has(f.id) || !kinds.includes(f.kind) || f.source!=='osm' ||
      f.confidence!=='mapped' || !Number.isFinite(Date.parse(f.snapshot)) || !f.tags || Object.values(f.tags).some(v=>typeof v!=='string') || !Array.isArray(f.coordinates) ||
      f.coordinates.length<(f.id.startsWith('way/') ? 2 : 1) || f.coordinates.some(p=>!isPoint(p) || !inBounds(p))) throw new Error('Invalid landscape feature')
    seen.add(f.id)
  }
  return data.features
}

export type TreeAnchor = {point:Point; id:string; confidence:'mapped'|'inferred'; height:number; radius:number}
const meters = (value: string|undefined, min:number, max:number, fallback:number) => {
  const n = /^([\d.]+)\s*(?:m)?$/.exec(value ?? '')
  return n && Number(n[1])>=min && Number(n[1])<=max ? Number(n[1]) : fallback
}
export function landscapeTrees(campus: Campus, features: Feature[]) {
  const project=projection(campus.origin)
  const map = (p:Point)=>project.toLocal(p)
  const trees: TreeAnchor[] = []
  for (const f of features.filter(f=>f.kind==='tree')) {
    trees.push({point:map(f.coordinates[0]),id:f.id,confidence:'mapped',
      height:meters(f.tags.height,2,25,6.5),radius:meters(f.tags.circumference,.25,4,1.1)/(2*Math.PI)})
  }
  for (const t of campus.trees) {
    if (!trees.some(a=>a.id===t.id || distance(a.point,map(t.point))<1)) trees.push({point:map(t.point),id:t.id,confidence:'mapped',height:6.5,radius:.18})
  }
  const paths = campus.paths.filter(p=>!Number(p.layer) && !p.tunnel).map(p=>p.points.map(map))
  for (const f of features.filter(f=>f.kind==='tree_row')) {
    const points=f.coordinates.map(map)
    let next=2.7, serial=0
    for(let i=1;i<points.length;i++) {
      const length=distance(points[i-1],points[i])
      if (!length) continue
      while(next<length) {
        const candidate=lerp(points[i-1],points[i],next/length)
        const geo=project.toGeo(candidate)
        if (!trees.some(t=>distance(t.point,candidate)<3.3) &&
          !paths.some(line=>line.some((p,j)=>j>0 && nearestOnSegment(candidate,line[j-1],p).gap<2.8)) &&
          !campus.buildings.some(b=>contains(b.geometry,geo)) && !campus.areas.some(a=>['water','sports'].includes(a.kind) && contains(a.geometry,geo))) {
          trees.push({point:candidate,id:f.id+'/'+serial++,confidence:'inferred',height:6.1+Math.sin(i*12)*1.1,radius:.17})
        }
        next+=5.8
      }
      next-=length
    }
  }
  return trees
}

export function barrierDimensions(f: Feature) {
  const fence=f.kind==='fence'
  return {radius:meters(f.tags.width,.04,1.5,fence ? .10 : .32)/2,height:meters(f.tags.height,.3,5,fence ? 1.65 : .95)}
}
