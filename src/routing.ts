import { polygons, type Campus, type Place, type Point } from './data.ts'
import { contains, distance, lerp, nearestOnSegment, polygonContains, projection } from './geo.ts'

export const walkingSpeed = 1.3
interface Segment { a: string; b: string; p: Point; q: Point; length: number; dir: number; name: string | null; steps: boolean; raised: boolean }
interface Snap { segment: Segment; point: Point; t: number; gap: number; approximate: boolean }
interface Edge { to: string; length: number; segment: Segment }
export interface Route {
  points: Point[]; length: number; seconds: number; stairs: boolean; approximate: boolean
  instructions: { text: string; distance: number }[]
}
export type Endpoint = { type: 'place'; place: Place } | { type: 'point'; point: Point; maxGap?: number }
export type RouteResult = { route: Route } | { error: string }

function connect(graph: Map<string, Edge[]>, from: string, to: string, length: number, segment: Segment) {
  const existing = graph.get(from)
  const edge = { to, length, segment }
  if (existing) existing.push(edge)
  else graph.set(from, [edge])
}

function angle(a: Point, b: Point, c: Point) {
  const [x, y] = [b[0] - a[0], b[1] - a[1]]
  const [u, v] = [c[0] - b[0], c[1] - b[1]]
  return Math.atan2(x * v - y * u, x * u + y * v)
}

function instructions(points: Point[], edges: Edge[]) {
  const out = [{ text: edges[0]?.segment.name ? 'Follow ' + edges[0].segment.name : 'Follow the mapped path', distance: 0 }]
  for (let i = 0; i < edges.length; i++) {
    const current = edges[i]
    const previous = edges[i - 1]
    if (previous && current.length > .05 && previous.length > .05) {
      const turn = angle(points[i - 1], points[i], points[i + 1])
      if (Math.abs(turn) > .62 || (current.segment.name && current.segment.name.toLowerCase() !== previous.segment.name?.toLowerCase()) ||
          current.segment.steps !== previous.segment.steps) {
        const action = Math.abs(turn) > 2.5 ? 'Turn back' : turn > .62 ? 'Turn right' : turn < -.62 ? 'Turn left' : 'Continue'
        out.push({
          text: current.segment.steps ? 'Take the mapped steps' : action + (current.segment.name ? ' onto ' + current.segment.name : ''),
          distance: 0,
        })
      }
    }
    out[out.length - 1].distance += current.length
  }
  if (edges[0]?.segment.steps) out[0].text = 'Take the mapped steps'
  out.push({ text: 'Arrive at the mapped destination point', distance: 0 })
  return out
}

export class WalkingGraph {
  private coords = new Map<string, Point>()
  private graph = new Map<string, Edge[]>()
  private segments: Segment[] = []
  private project: ReturnType<typeof projection>
  private obstacles: { id: string; rings: Point[][]; limits: [number, number, number, number] }[] = []

  private data: Campus

  constructor(data: Campus) {
    this.data = data
    this.project = projection(data.origin)
    const blocked = new Set(data.blockedNodes)
    for (const path of data.paths) {
      if (!path.walkable) continue
      const points = path.points.map(this.project.toLocal)
      for (let i = 1; i < points.length; i++) {
        const a = path.nodes[i - 1], b = path.nodes[i]
        if (blocked.has(a) || blocked.has(b)) continue
        const p = points[i - 1], q = points[i]
        const length = distance(p, q)
        if (!length) continue
        const segment = { a, b, p, q, length, dir: path.direction, name: path.name, steps: path.steps,
          raised: (Number(path.layer) !== 0 && Number.isFinite(Number(path.layer))) || (Boolean(path.bridge) && path.bridge !== 'no') || (Boolean(path.tunnel) && path.tunnel !== 'no') }
        this.coords.set(a, p)
        this.coords.set(b, q)
        this.segments.push(segment)
        if (segment.dir >= 0) connect(this.graph, a, b, length, segment)
        if (segment.dir <= 0) connect(this.graph, b, a, length, segment)
      }
    }
    for (const object of [...data.buildings, ...data.areas.filter(a => a.kind === 'water')]) {
      for (const polygon of polygons(object.geometry)) {
        const rings = polygon.map(ring => ring.map(this.project.toLocal))
        const xs = rings[0].map(p => p[0]), ys = rings[0].map(p => p[1])
        this.obstacles.push({ id: object.id, rings, limits: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] })
      }
    }
  }

  nearestPoint(point: Point, maxGap = 35): { point: Point; gap: number } | undefined {
    const snap = this.snap({ type: 'point', point, maxGap })
    return snap ? { point: this.project.toGeo(snap.point), gap: snap.gap } : undefined
  }

  walkStart(endpoint: Endpoint) {
    const snap = this.snap(endpoint)
    return snap ? this.project.toGeo(snap.point) : undefined
  }

  private visible(from: Point, to: Point, allowBoundary: boolean) {
    const n = Math.max(1, Math.ceil(distance(from, to) / 1.2))
    const left = Math.min(from[0], to[0]), right = Math.max(from[0], to[0])
    const top = Math.min(from[1], to[1]), bottom = Math.max(from[1], to[1])
    const nearby = this.obstacles.filter(o => left <= o.limits[2] && right >= o.limits[0] && top <= o.limits[3] && bottom >= o.limits[1])
    for (let i = 1; i <= n; i++) {
      const p = lerp(from, to, i / n)
      if (!allowBoundary && !contains(this.data.campusBoundary, this.project.toGeo(p))) return false
      if (nearby.some(o => polygonContains(p, o.rings))) return false
    }
    return true
  }

  private snap(endpoint: Endpoint): Snap | undefined {
    const place = endpoint.type === 'place' ? endpoint.place : undefined
    if (place?.restricted) return undefined
    const location = this.project.toLocal(endpoint.type === 'place' ? endpoint.place.point : endpoint.point)
    const entrance = place?.entranceId?.split('/')[1] ?? (place?.category === 'gate' ? place.id.split('/')[1] : undefined)
    if (entrance) {
      const segment = this.segments.find(s => s.a === entrance || s.b === entrance)
      if (segment) return { segment, t: segment.a === entrance ? 0 : 1, point: this.coords.get(entrance)!, gap: 0, approximate: false }
    }
    const footprint = place?.buildingId ? this.obstacles.filter(b => b.id === place.buildingId) : []
    const maxGap = endpoint.type === 'point' ? endpoint.maxGap ?? 48 : 68
    const perimeter = footprint.flatMap(o => o.rings.flatMap(r => r.slice(1).map((q, i) => [r[i], q] as const)))
    const candidates: (Snap & { from: Point; preference: number })[] = []
    const add = (segment: Segment, from: Point, p: Point, t: number, gap: number) => {
      if (gap <= maxGap) candidates.push({ segment, point: p, from, t, gap, approximate: Boolean(place && (footprint.length || gap > 1)), preference: gap + distance(from, location) * .06 })
    }
    for (const segment of this.segments) {
      if (segment.raised) continue
      const { p, q } = segment
      if (perimeter.length) {
        const close = nearestOnSegment(location, p, q).gap
        if (close > maxGap + Math.max(...perimeter.map(([a]) => distance(a, location)))) continue
        for (const [a, b] of perimeter) {
          const match = nearestOnSegment(a, p, q)
          add(segment, a, match.point, match.t, match.gap)
          const towardStart = nearestOnSegment(p, a, b)
          add(segment, towardStart.point, p, 0, towardStart.gap)
          const towardEnd = nearestOnSegment(q, a, b)
          add(segment, towardEnd.point, q, 1, towardEnd.gap)
        }
      } else {
        const match = nearestOnSegment(location, p, q)
        add(segment, location, match.point, match.t, match.gap)
      }
    }
    candidates.sort((a, b) => a.preference - b.preference)
    return candidates.find(c => this.visible(c.from, c.point, place?.category === 'gate' || c.gap < .2))
  }

  route(from: Endpoint, to: Endpoint): RouteResult {
    if ([from, to].some(e => e.type === 'place' && e.place.restricted)) return { error: 'This gate has mapped access restrictions and is excluded from walking routes.' }
    const start = this.snap(from), end = this.snap(to)
    if (!start || !end) return { error: !start ? 'No mapped walking path near the start.' : 'No mapped walking path near the destination.' }
    const extra = new Map<string, Edge[]>()
    const points = new Map<string, Point>([['start', start.point], ['end', end.point]])
    const coordinate = (key: string) => points.get(key) ?? this.coords.get(key)!
    for (const [key, snap] of [['start', start], ['end', end]] as const) {
      const { a, b, length, dir } = snap.segment
      const before = snap.t * length, after = length - before
      if (key === 'start') {
        if (dir <= 0 || before < .001) connect(extra, key, a, before, snap.segment)
        if (dir >= 0 || after < .001) connect(extra, key, b, after, snap.segment)
      } else {
        if (dir >= 0 || before < .001) connect(extra, a, key, before, snap.segment)
        if (dir <= 0 || after < .001) connect(extra, b, key, after, snap.segment)
      }
    }
    const direct = end.t - start.t
    if (start.segment === end.segment && (Math.abs(direct) < 1e-6 || !start.segment.dir || Math.sign(direct) === start.segment.dir)) {
      connect(extra, 'start', 'end', Math.abs(direct) * start.segment.length, start.segment)
    }
    const open = new Set(['start'])
    const cost = new Map<string, number>([['start', 0]])
    const cameFrom = new Map<string, { from: string; edge: Edge }>()
    const estimate = (node: string) => cost.get(node)! + distance(coordinate(node), end.point)
    while (open.size) {
      let node = ''
      let best = Infinity
      for (const candidate of open) {
        const score = estimate(candidate)
        if (score < best) { node = candidate; best = score }
      }
      if (node === 'end') {
        const edges: Edge[] = []
        const geometry = [end.point]
        let cursor = node
        while (cursor !== 'start') {
          const prev = cameFrom.get(cursor)!
          geometry.push(coordinate(prev.from))
          edges.push(prev.edge)
          cursor = prev.from
        }
        const length = cost.get(node)!
        geometry.reverse()
        edges.reverse()
        return { route: { points: geometry.map(this.project.toGeo), length, seconds: length / walkingSpeed,
          stairs: edges.some(e => e.length > .01 && e.segment.steps), approximate: start.approximate || end.approximate,
          instructions: instructions(geometry, edges) } }
      }
      open.delete(node)
      const neighbors = [...(this.graph.get(node) ?? []), ...(extra.get(node) ?? [])]
      for (const edge of neighbors) {
        const next = cost.get(node)! + edge.length
        if (next >= (cost.get(edge.to) ?? Infinity)) continue
        cost.set(edge.to, next)
        cameFrom.set(edge.to, { from: node, edge })
        open.add(edge.to)
      }
    }
    return { error: 'No connected mapped walking route between these points.' }
  }

  streetHeading(point: Point, toward: Point) {
    const p = this.project.toLocal(point), target = this.project.toLocal(toward)
    const preference: Point = [target[0] - p[0], target[1] - p[1]]
    let rating = -Infinity
    let heading = Math.atan2(preference[0], -preference[1])
    for (const segment of this.segments) {
      if (segment.raised || nearestOnSegment(p, segment.p, segment.q).gap > .9) continue
      for (const end of [segment.p, segment.q]) {
        const length = distance(p, end)
        if (length < .5) continue
        const [x, z] = [(end[0] - p[0]) / length, (end[1] - p[1]) / length]
        const alignment = (x * preference[0] + z * preference[1]) / Math.max(1, Math.hypot(...preference))
        const score = alignment + Math.min(30, length) * .006
        if (score > rating) { heading = Math.atan2(x, -z); rating = score }
      }
    }
    return heading
  }

  moveAlong(point: Point, desired: Point): Point {
    const p = this.project.toLocal(point), q = this.project.toLocal(desired)
    let best = 3.5
    let result = point
    for (const segment of this.segments) {
      if (segment.raised) continue
      const from = nearestOnSegment(p, segment.p, segment.q)
      if (from.gap > 1.5) continue
      const next = nearestOnSegment(q, segment.p, segment.q)
      if (next.gap >= best || !contains(this.data.campusBoundary, this.project.toGeo(next.point))) continue
      const nextPoint = this.project.toGeo(next.point)
      if (!this.visible(p, next.point, false)) continue
      best = next.gap
      result = nextPoint
    }
    return result
  }
}

export function routePosition(points: Point[], traveled: number, origin: Point) {
  const project = projection(origin)
  const targets = points.map(project.toLocal)
  let remaining = traveled
  for (let i = 1; i < targets.length; i++) {
    const a = targets[i - 1], b = targets[i]
    const length = distance(a, b)
    if (!length) continue
    if (remaining <= length || i === targets.length - 1) {
      return { point: project.toGeo(lerp(a, b, Math.min(1, remaining / length))), heading: Math.atan2(b[0] - a[0], a[1] - b[1]) }
    }
    remaining -= length
  }
  return { point: points[points.length - 1], heading: 0 }
}
