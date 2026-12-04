import { polygons, type Campus, type Point, type Polygon } from '../data.ts'
import { nearestOnSegment, polygonContains, projection } from '../geo.ts'
import type { Heightfield } from '../terrain/heightfield.ts'

type Obstacle = { id: string; rings?: Polygon; center?: Point; segment?: [Point,Point]; radius: number; top?: number; height: number }
const cellSize = 12
export const maxSlope = 1
export const maxStep = .30

class Grid<T> {
  private cells = new Map<string, T[]>()
  add(item: T, points: Point[], margin = 0) {
    const xs = points.map(p => p[0]), zs = points.map(p => p[1])
    for (let x = Math.floor((Math.min(...xs)-margin)/cellSize); x <= Math.floor((Math.max(...xs)+margin)/cellSize); x++) {
      for (let z = Math.floor((Math.min(...zs)-margin)/cellSize); z <= Math.floor((Math.max(...zs)+margin)/cellSize); z++) {
        const key = x + ',' + z
        const entries = this.cells.get(key)
        if (entries) entries.push(item)
        else this.cells.set(key, [item])
      }
    }
  }
  at([x,z]: Point) { return this.cells.get(Math.floor(x/cellSize) + ',' + Math.floor(z/cellSize)) ?? [] }
}

export const playerRadius = .28

/** Y up, X east, Z south. Ground uses the same terrain triangles as the renderer. */
export class PlayWorld {
  private obstacles = new Grid<Obstacle>()
  private bounds: Polygon[]
  private terrain?: Heightfield
  constructor(data: Campus, landscape: Point[] = [], terrain?: Heightfield) {
    this.terrain = terrain
    const local = projection(data.origin).toLocal
    this.bounds = polygons(data.campusBoundary).map(p => p.map(r => r.map(local)))
    for (const building of data.buildings) {
      for (const polygon of polygons(building.geometry)) {
        const rings = polygon.map(r => r.map(local))
        this.obstacles.add({ id:building.id, rings, radius: 0, top:(terrain?.foundation(building.geometry,local) ?? 0) + building.heightM + 2, height:0 }, rings[0], 1)
      }
    }
    for (const area of data.areas) {
      for (const polygon of polygons(area.geometry)) {
        const rings = polygon.map(r => r.map(local))
        if (area.kind === 'water') this.obstacles.add({ id:area.id, rings, radius:0, height:.30 }, rings[0], 1)
      }
    }
    for (const [i,point] of landscape.entries()) this.addCylinder(point,.21,2.5,'tree/'+i)
  }
  addCylinder(center: Point, radius: number, height: number, id = 'prop') {
    this.obstacles.add({id,center,radius,height},[center],radius+1)
  }
  addBarrier(segment: [Point,Point], radius:number, height:number, id:string) {
    this.obstacles.add({id,segment,radius,height},segment,radius+1)
  }
  contact(p: Point, radius: number, cameraHeight?: number) {
    const ground = this.terrain?.at(p) ?? 0
    if (cameraHeight !== undefined && cameraHeight-radius < ground) return 'terrain'
    return this.obstacles.at(p).find(o => {
      if (cameraHeight !== undefined && cameraHeight > (o.top ?? ground+o.height)+radius) return false
      if (o.center) return Math.hypot(p[0]-o.center[0],p[1]-o.center[1]) < radius + o.radius
      if (o.segment) return nearestOnSegment(p,...o.segment).gap < radius+o.radius
      const rings = o.rings!
      if (polygonContains(p,rings)) return true
      return rings.some(ring => {
        for (let i=1;i<ring.length;i++) if (nearestOnSegment(p,ring[i-1],ring[i]).gap < radius) return true
        return false
      })
    })?.id
  }
  solid(p: Point, radius: number, cameraHeight?: number) { return this.contact(p,radius,cameraHeight) !== undefined }
  ground(p: Point) {
    if (this.terrain) return this.terrain.covers(p) ? this.terrain.at(p) : undefined
    return this.bounds.some(r=>polygonContains(p,r)) ? 0 : undefined
  }
  atWorldEdge([x,z]:Point) {
    const t=this.terrain
    return Boolean(t && Math.min(x-t.data.west,t.east-x,z-t.data.north,t.south-z)<5)
  }
  blocked(from: Point, to: Point, radius = playerRadius) {
    const y = this.ground(to), fromY = this.ground(from)
    if (y === undefined || fromY === undefined) return 'terrain extent'
    const solid = this.contact(to,radius)
    if (solid) return solid
    const run = Math.hypot(to[0]-from[0],to[1]-from[1])
    const look = .30
    if (run && y>fromY && (y-fromY)/run>maxSlope) {
      const ahead = this.ground([from[0]+(to[0]-from[0])*look/run,from[1]+(to[1]-from[1])*look/run])
      if (ahead === undefined || ahead-fromY>maxStep) return 'steep terrain'
    }
    return undefined
  }
  valid(p: Point, radius = playerRadius) { return this.ground(p) !== undefined && !this.solid(p,radius) }
  safe(point: Point, range = 5): Point | undefined {
    if (this.valid(point,.45)) return point
    for (let r = .4; r <= range; r += .4) {
      for (let i = 0; i < 16; i++) {
        const angle = i*Math.PI/8
        const p: Point = [point[0]+r*Math.sin(angle),point[1]+r*Math.cos(angle)]
        if (this.valid(p,.45)) return p
      }
    }
  }
  slide(p: Point, dx: number, dz: number, radius = playerRadius): Point {
    if (!dx && !dz) return p
    const both: Point = [p[0]+dx,p[1]+dz]
    if (!this.blocked(p,both,radius)) return both
    const distance = Math.hypot(dx,dz)
    // At corners, try tangents in order of forward progress, never more than the requested distance.
    for (const deflection of [.33,.66,1.02,1.34]) {
      const heading = Math.atan2(dz,dx), speed = distance*Math.cos(deflection)
      for (const side of [-1,1]) {
        const angle = heading+side*deflection
        const candidate: Point = [p[0]+Math.cos(angle)*speed,p[1]+Math.sin(angle)*speed]
        if (!this.blocked(p,candidate,radius)) return candidate
      }
    }
    return p
  }
  sight(from: Point, to: Point, y: number, radius = .08) {
    const startY = (this.ground(from) ?? 0)+y, endY = (this.ground(to) ?? startY-y)+y
    const length = Math.hypot(to[0]-from[0],to[1]-from[1])
    const samples = Math.ceil(length/.17)
    for (let i = 1; i < samples; i++) {
      const t = i/samples
      if (this.solid([from[0]+(to[0]-from[0])*t,from[1]+(to[1]-from[1])*t],radius,startY+(endY-startY)*t)) return false
    }
    return true
  }
}
