import { polygons, type Point, type Polygon, type Shape } from './data.ts'

const rad = Math.PI / 180
const radius = 6371008.8
export const metersPerDegree = radius * rad
export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

export function projection(origin: Point) {
  const longitudeScale = metersPerDegree * Math.cos(origin[1] * rad)
  return {
    toLocal: ([lon, lat]: Point): Point => [(lon - origin[0]) * longitudeScale, (origin[1] - lat) * metersPerDegree],
    toGeo: ([x, z]: Point): Point => [origin[0] + x / longitudeScale, origin[1] - z / metersPerDegree],
  }
}

export function haversine(a: Point, b: Point) {
  const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function nearestOnSegment(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const magnitude = dx ** 2 + dy ** 2
  const t = magnitude ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / magnitude)) : 0
  const point = lerp(a, b, t)
  return { point, t, gap: distance(p, point) }
}

export function ringContains(p: Point, ring: Point[]) {
  let inside = false
  for (let i = 1; i < ring.length; i++) {
    const [x, z] = ring[i]
    const [a, b] = ring[i - 1]
    if ((z > p[1]) !== (b > p[1]) && p[0] < (a - x) * (p[1] - z) / (b - z) + x) inside = !inside
  }
  return inside
}

export function polygonContains(p: Point, rings: Polygon) {
  return ringContains(p, rings[0]) && !rings.slice(1).some(r => ringContains(p, r))
}

export const contains = (shape: Shape, p: Point) => polygons(shape).some(polygon => polygonContains(p, polygon))

export function bounds(points: Point[]) {
  const minX = Math.min(...points.map(p => p[0])), maxX = Math.max(...points.map(p => p[0]))
  const minZ = Math.min(...points.map(p => p[1])), maxZ = Math.max(...points.map(p => p[1]))
  return { minX, maxX, minZ, maxZ, width: maxX - minX, depth: maxZ - minZ, center: [(minX + maxX) / 2, (minZ + maxZ) / 2] as Point }
}
