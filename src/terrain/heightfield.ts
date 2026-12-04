import { isPoint, polygons, type Campus, type Point, type Shape } from '../data.ts'
import { projection } from '../geo.ts'

interface Samples {
  version: 1; origin: Point; west: number; north: number; spacing: number
  columns: number; rows: number; baseM: number; centimeters: number[]
  verticalScale: 1
  source: { id:string; product:string; notice:string; license:string; citationUrl:string; url:string; accessed:string; inputSha256:string;
    verticalDatum:string; nativeMeters:Point; estimatedCampusRange:Point; nativeCampusRange:Point; method:string;
    uncertainty:string; modelSpreadM?:{median:number;p95:number} }
}

export function loadHeightfield(value: unknown, campus: Campus) {
  const data = value as Partial<Samples> | null
  if (!data || data.version !== 1 || data.verticalScale !== 1 || !isPoint(data.origin) || data.origin.some((v,i)=>v!==campus.origin[i]) ||
    ![data.west,data.north,data.spacing,data.baseM].every(Number.isFinite) ||
    !(data.spacing! >= 2 && data.spacing! <= 50) ||
    ![data.columns,data.rows].every(n=>Number.isInteger(n) && n! >= 2 && n! <= 512) ||
    !Array.isArray(data.centimeters) || data.centimeters.length !== data.rows!*data.columns! ||
    data.centimeters.some(n=>!Number.isInteger(n) || Math.abs(n)>15000) ||
    !data.source || typeof data.source.product !== 'string' || typeof data.source.notice !== 'string' ||
    ![data.source.license,data.source.citationUrl,data.source.url].every(url=>typeof url==='string' && url.startsWith('https://')) ||
    !/^[a-f0-9]{64}$/.test(data.source.inputSha256) || data.source.verticalDatum!=='EGM2008 / EPSG:3855' ||
    !Number.isFinite(Date.parse(data.source.accessed)) ||
    ![data.source.nativeMeters,data.source.estimatedCampusRange,data.source.nativeCampusRange]
      .every(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite))) {
    throw new Error('Invalid terrain grid')
  }
  const terrain = new Heightfield(data as Samples)
  const local = projection(campus.origin).toLocal
  if (polygons(campus.campusBoundary).some(rings=>rings[0].some(p=>!terrain.covers(local(p))))) throw new Error('Incomplete terrain coverage')
  return terrain
}

export class Heightfield {
  readonly data: Samples
  constructor(data: Samples) { this.data = data }
  get east() { return this.data.west+(this.data.columns-1)*this.data.spacing }
  get south() { return this.data.north+(this.data.rows-1)*this.data.spacing }
  covers([x,z]: Point) { return x>=this.data.west && x<=this.east && z>=this.data.north && z<=this.south }
  node(i: number,j: number) { return this.data.centimeters[i*this.data.columns+j]*.01 }
  at([x,z]: Point) {
    const {west,north,spacing,columns,rows} = this.data
    const u = Math.max(0,Math.min(columns-1,(x-west)/spacing))
    const v = Math.max(0,Math.min(rows-1,(z-north)/spacing))
    const j = Math.min(columns-2,Math.floor(u)), i = Math.min(rows-2,Math.floor(v))
    const a = u-j, b = v-i
    // Mesh diagonal joins the northeast and southwest nodes.
    const ne = this.node(i,j+1), sw = this.node(i+1,j)
    return a+b<=1
      ? this.node(i,j)*(1-a-b)+ne*a+sw*b
      : this.node(i+1,j+1)*(a+b-1)+ne*(1-b)+sw*(1-a)
  }
  foundation(shape: Shape, local: (p:Point)=>Point) {
    const samples: number[] = []
    for (const polygon of polygons(shape)) for (const ring of polygon) {
      for (let i=1;i<ring.length;i++) {
        const [x,z] = local(ring[i-1]), [xx,zz] = local(ring[i])
        const n = Math.max(1,Math.ceil(Math.hypot(xx-x,zz-z)/this.data.spacing))
        for (let s=0;s<n;s++) samples.push(this.at([x+(xx-x)*s/n,z+(zz-z)*s/n]))
      }
    }
    // Use a typical upper perimeter grade, without letting one modeled pixel lift the entire building.
    samples.sort((a,b)=>a-b)
    return samples[Math.floor((samples.length-1)*.65)]
  }
}

export type GroundHeight = (point:Point)=>number

export function groundReading(terrain: Heightfield | undefined, point: Point) {
  if (!terrain || !terrain.covers(point)) return undefined
  const relative = terrain.at(point)
  return { relative, absolute:terrain.data.baseM+relative, datum:terrain.data.source.verticalDatum, source:terrain.data.source.product }
}

export function formatGround(reading: ReturnType<typeof groundReading>) {
  return reading ? `≈ ${Math.round(reading.absolute)} m · EGM2008` : 'Absolute elevation unavailable'
}
