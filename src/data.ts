export type Point = [number, number]
export type Polygon = Point[][]
export type Shape = { type: 'Polygon'; coordinates: Polygon } | { type: 'MultiPolygon'; coordinates: Polygon[] }
export type Category = keyof typeof categories
export type Amenity = keyof typeof amenities

export const categories = {
  academic: 'Academic', hostel: 'Hostels', student: 'Student life', food: 'Food & drink',
  service: 'Services', sports: 'Sports', health: 'Health', gate: 'Gates', greenery: 'Green spaces', other: 'Other places',
} as const

export const amenities = {
  toilet: 'Public toilets', drinking_water: 'Drinking water', atm: 'ATMs', pharmacy: 'Pharmacy',
  photocopy: 'Photocopy', cycle_repair: 'Cycle repair', laundry: 'Laundry',
  restaurant: 'Restaurants', fast_food: 'Fast food', cafe: 'Cafés',
} as const

export const categoryColors: Record<Category, string> = {
  academic: '#94503d', hostel: '#5c5389', student: '#9e553b', food: '#a16030', service: '#526d91',
  sports: '#27714c', health: '#a14050', gate: '#286a61', greenery: '#527246', other: '#645f58',
}

interface Sourced { id: string; sourceIds: string[] }
export interface Building extends Sourced {
  geometry: Shape; heightM: number; heightStatus: 'estimated' | 'source_verified'; heightEvidence: string
  category: Category; name: string | null; appearance?: string | null; appearanceSourceIds?: string[]
}
export interface Place extends Sourced {
  name: string; category: Category; point: Point; aliases: string[]; buildingId: string | null
  entranceId: string | null; description: string | null; featured: boolean; restricted?: boolean; featuredOrder?: number | null; amenity?: Amenity | null
  fieldSources?: Record<string, string[]>; fieldConfidence?: Record<string, string>
}
export interface Path extends Sourced {
  osmId: string; points: Point[]; nodes: string[]; highway: string; name: string | null
  access: string | null; foot: string | null; steps: boolean; bridge: string | null; tunnel: string | null
  layer: string; walkable: boolean; direction: -1 | 0 | 1
}
export interface Area extends Sourced { sport?: string | null; leisure?: string | null; geometry: Shape; kind: 'water' | 'sports' | 'green' | 'woods' }
export interface Mark extends Sourced { point: Point }
export interface Person extends Sourced { name: string; department: string; placeId: string; publishedOfficeRoom: string | null; directoryUrl: string }
export interface Campus {
  schemaVersion: 1; kind: 'release' | 'fixture'; generatedAt: string; osmTimestamp: string; sourceIds: string[]
  origin: Point; campusBoundary: Shape; boundaryId: string; boundaryReview: { name: string; source: string; checkedAt: string }
  buildings: Building[]; areas: Area[]; paths: Path[]; places: Place[]; trees: Mark[]; entrances: Mark[]; blockedNodes: string[]; people: Person[]
}
export interface Source {
  id: string; url: string; type: string; license: string; accessedAt: string; sha256?: string; dataTimestamp?: string; boundaryUrl?: string
}
export interface Coverage {
  buildings: number; namedPlaces: number; routableKm: number; landmarkChecklistMapped: number; landmarkChecklistTotal: number
  peopleWithRoom: number; landmarks: {name: string; status: string; ids: string[]}[]
}
export const polygons = (shape: Shape): Polygon[] => shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : []
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const optionalText = (v: unknown) => v === null || str(v)
const textList = (v: unknown): v is string[] => Array.isArray(v) && v.every(str)
const stamped = (v: unknown) => str(v) && Number.isFinite(Date.parse(v))
const equals = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1]
export const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && Math.abs(v[0]) <= 180 && Math.abs(v[1]) <= 90
const isCategory = (v: unknown) => str(v) && Object.hasOwn(categories, v)
const recordPattern = /^(?:node|way|relation)\/\d+(?::\d+)?$/
export const safeUrl = (value: unknown): string | undefined => {
  if (!str(value)) return undefined
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined } catch { return undefined }
}

function ring(v: unknown): boolean {
  if (!Array.isArray(v) || v.length < 4 || !v.every(isPoint) || !equals(v[0], v.at(-1) as Point)) return false
  const [x, y] = v[0]
  const area = v.slice(1).reduce((sum, [px, py], i) => sum + (v[i][0] - x) * (py - y) - (px - x) * (v[i][1] - y), 0)
  return Math.abs(area) > 1e-14 && new Set(v.slice(0, -1).map(p => p.join(','))).size === v.length - 1
}

function geometry(v: unknown): boolean {
  if (!isRecord(v)) return false
  const polygon = (p: unknown) => list(p).length > 0 && list(p).every(ring)
  return v.type === 'Polygon' ? polygon(v.coordinates) : v.type === 'MultiPolygon' && list(v.coordinates).length > 0 && list(v.coordinates).every(polygon)
}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export function validateCampus(v: unknown, fixture = false): Campus {
  ensure(isRecord(v) && v.schemaVersion === 1 && (v.kind === 'release' || (fixture && v.kind === 'fixture')), 'Unsupported or fixture campus data')
  ensure(stamped(v.generatedAt) && stamped(v.osmTimestamp) && textList(v.sourceIds) && v.sourceIds.includes('osm') &&
    new Set(v.sourceIds).size === v.sourceIds.length && isPoint(v.origin) && geometry(v.campusBoundary) &&
    str(v.boundaryId) && recordPattern.test(v.boundaryId) && isRecord(v.boundaryReview) &&
    str(v.boundaryReview.name) && stamped(v.boundaryReview.checkedAt) && safeUrl(v.boundaryReview.source), 'Invalid campus metadata or geometry')
  for (const key of ['buildings', 'places', 'paths']) {
    ensure(Array.isArray(v[key]), 'Missing ' + key)
    ensure(v[key].length > 0, 'Campus data is empty')
  }
  const sourceIds = v.sourceIds
  const sourceList = (ids: unknown) => textList(ids) && ids.length > 0 && ids.every(id => sourceIds.includes(id))
  const ids = (key: string, check: (item: Record<string, unknown>) => unknown) => {
    ensure(Array.isArray(v[key]), 'Missing ' + key)
    const seen = new Set<string>()
    for (const item of list(v[key])) {
      ensure(isRecord(item) && str(item.id) && (key === 'people' || recordPattern.test(item.id)) && !seen.has(item.id) &&
        sourceList(item.sourceIds) && check(item), 'Invalid ' + key + ' entry ' + (isRecord(item) ? String(item.id) : ''))
      seen.add(item.id)
    }
    return seen
  }
  const buildings = ids('buildings', b => geometry(b.geometry) && Number.isFinite(b.heightM) && Number(b.heightM) > 0 &&
    Number(b.heightM) <= 150 && ['estimated', 'source_verified'].includes(String(b.heightStatus)) && str(b.heightEvidence) &&
    isCategory(b.category) && optionalText(b.name) && (!b.appearanceSourceIds || list(b.appearanceSourceIds).every(s => str(s) && sourceIds.includes(s))))
  const entrances = ids('entrances', e => isPoint(e.point) && /^node\/\d+$/.test(String(e.id)))
  const places = ids('places', p => isPoint(p.point) && str(p.name) && textList(p.aliases) && isCategory(p.category) &&
    typeof p.featured === 'boolean' && optionalText(p.description) &&
    (p.restricted === undefined || typeof p.restricted === 'boolean') &&
    (p.amenity == null || (str(p.amenity) && Object.hasOwn(amenities, p.amenity))) &&
    (p.featuredOrder == null || (Number.isSafeInteger(p.featuredOrder) && Number(p.featuredOrder) > 0)) &&
    (p.buildingId === null || (str(p.buildingId) && buildings.has(p.buildingId))) &&
    (p.entranceId === null || (str(p.entranceId) && entrances.has(p.entranceId))) &&
    (!p.fieldSources || (isRecord(p.fieldSources) && Object.values(p.fieldSources).every(sourceList))))
  ids('people', p => str(p.name) && str(p.department) && str(p.placeId) && places.has(p.placeId) &&
    optionalText(p.publishedOfficeRoom) && safeUrl(p.directoryUrl))
  ids('areas', a => geometry(a.geometry) && ['water', 'sports', 'green', 'woods'].includes(String(a.kind)))
  ids('trees', t => isPoint(t.point))
  ensure(textList(v.blockedNodes) && v.blockedNodes.every(n => /^\d+$/.test(n)), 'Invalid blocked path nodes')
  const graphNodes = new Map<string, Point>()
  const openNodes = new Set<string>()
  const blocked = new Set(v.blockedNodes)
  const paths = ids('paths', p => {
    if (!Array.isArray(p.points) || p.points.length < 2 || !p.points.every(isPoint) || !textList(p.nodes) ||
      p.nodes.length !== p.points.length || !p.nodes.every(n => /^\d+$/.test(n)) || !str(p.highway) ||
      !str(p.osmId) || !/^way\/\d+$/.test(p.osmId) || typeof p.walkable !== 'boolean' || typeof p.steps !== 'boolean' ||
      !optionalText(p.name) || !optionalText(p.access) || !optionalText(p.foot) || ![-1, 0, 1].includes(Number(p.direction)) ||
      (p.walkable && (['no', 'private', 'use_sidepath'].includes(String(p.foot)) ||
        (['no', 'private', 'customers', 'delivery', 'agricultural', 'forestry'].includes(String(p.access)) &&
          !['yes', 'designated', 'permissive', 'official'].includes(String(p.foot)))))) return false
    for (const [i, node] of p.nodes.entries()) {
      const prior = graphNodes.get(node)
      if ((i && equals(p.points[i], p.points[i - 1])) || (prior && !equals(prior, p.points[i]))) return false
      graphNodes.set(node, p.points[i])
      if (p.walkable && !blocked.has(node)) openNodes.add(node)
    }
    return true
  })
  ensure(buildings.size && places.size && paths.size && openNodes.size > 1, 'Campus data is empty')
  for (const id of entrances) ensure(openNodes.has(id.split('/')[1]), 'Entrance is disconnected from the walking graph')
  return v as unknown as Campus
}

export function validateSources(v: unknown, campus: Campus): Source[] {
  const seen = new Set<string>()
  for (const s of list(v)) {
    ensure(isRecord(s) && str(s.id) && !seen.has(s.id) && campus.sourceIds.includes(s.id) && safeUrl(s.url) &&
      str(s.type) && str(s.license) && stamped(s.accessedAt), 'Invalid source manifest')
    if (s.id === 'osm') ensure(s.license === 'ODbL 1.0' && str(s.sha256) && /^[0-9a-f]{64}$/.test(s.sha256) &&
      s.dataTimestamp === campus.osmTimestamp && safeUrl(s.boundaryUrl), 'Invalid OSM provenance')
    seen.add(s.id)
  }
  ensure(seen.size === campus.sourceIds.length, 'Campus source manifest is incomplete')
  return v as Source[]
}
