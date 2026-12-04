import type { Campus, Path, Point, Polygon } from '../../src/data.ts'
import { projection } from '../../src/geo.ts'

export const origin: Point = [77.19, 28.54]
export const geo = projection(origin).toGeo
export const local = projection(origin).toLocal
const stamp = '2026-01-01T12:00:00Z'
const square = (a: number, b: number, c: number, d: number): Point[] =>
  [[a, b], [c, b], [c, d], [a, d], [a, b]].map(p => geo(p as Point))
export const outline: Polygon = [square(-200, -200, 200, 200)]
export const hollow: Polygon = [square(-130, -130, -100, -100), square(-121, -121, -109, -109)]
export function path(id: string, points: Point[], nodes: string[], options: Partial<Path> = {}): Path {
  return {
    id: 'way/' + id + ':0', osmId: 'way/' + id, highway: 'footway', name: null, access: null, foot: null,
    bridge: null, tunnel: null, layer: '0', walkable: true,
    direction: 0, steps: false, points: points.map(geo), nodes, sourceIds: ['osm'], ...options,
  }
}
export function fixture(paths: Path[] = [path('1', [[0, 0], [100, 0]], ['1', '2'])]): Campus {
  return { schemaVersion: 1, kind: 'fixture', generatedAt: stamp, osmTimestamp: stamp, sourceIds: ['osm'], origin,
    campusBoundary: { type: 'Polygon', coordinates: outline }, boundaryId: 'way/999',
    boundaryReview: { name: 'Synthetic test grid', source: 'https://example.com/fixture', checkedAt: stamp },
    buildings: [{ id: 'way/30', geometry: { type: 'Polygon', coordinates: hollow }, heightM: 9,
      heightStatus: 'estimated', heightEvidence: 'Fixture', category: 'academic', name: 'Fixture Hall', sourceIds: ['osm'] }],
    paths, trees: [], areas: [], entrances: [], blockedNodes: [],
    places: [{ id: 'way/30', point: geo([-125, -125]), category: 'academic', name: 'Fixture Hall', aliases: ['FH'],
      buildingId: 'way/30', entranceId: null, description: null, featured: true, sourceIds: ['osm'] }],
    people: [{ id: 'fixture-faculty', name: 'Fixture Faculty', placeId: 'way/30', department: 'Synthetic Studies',
      publishedOfficeRoom: null, sourceIds: ['osm'], directoryUrl: 'https://example.com/fixture' }] }
}
