import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { safeUrl, validateCampus, validateSources, type Point } from '../src/data.ts'
import { contains, distance, haversine, nearestOnSegment } from '../src/geo.ts'
import { trackLocation } from '../src/location.ts'
import { routePosition, WalkingGraph, walkingSpeed, type Endpoint } from '../src/routing.ts'
import { indexCampus, normalize, search } from '../src/search.ts'
import { readState, writeState } from '../src/url.ts'
import { fixture, geo, hollow, local, origin, path } from './fixtures/grid.ts'

const campus = validateCampus(JSON.parse(readFileSync('public/data/campus.json', 'utf8')))
const endpoint = (x: number, y: number, maxGap = 1): Endpoint => ({ type: 'point', point: geo([x, y]), maxGap })
const buffer = .08
const equalWithin = (actual: number, expected: number, gap = buffer) => assert.ok(Math.abs(actual - expected) < gap, `${actual} ≈ ${expected}`)

test('meters, world order, round trip and independent haversine', () => {
  const p: Point = [512, -377]
  equalWithin(local(geo(p))[0], p[0], 1e-6)
  equalWithin(local(geo(p))[1], p[1], 1e-6)
  assert.ok(geo(p)[0] > origin[0] && geo(p)[1] > origin[1])
  equalWithin(haversine(origin, geo(p)), Math.hypot(...p), .03)
})
test('point in footprint honors courtyard holes and multipart shapes', () => {
  const shape = { type: 'MultiPolygon' as const, coordinates: [hollow] }
  assert.equal(contains(shape, geo([-125, -125])), true)
  assert.equal(contains(shape, geo([-115, -115])), false)
  assert.equal(contains(shape, origin), false)
})
test('release validator excludes fixtures and empty paths; provenance is complete', () => {
  assert.throws(() => validateCampus(fixture()), /fixture/)
  assert.doesNotThrow(() => validateCampus(fixture(), true))
  assert.throws(() => validateCampus({ ...campus, paths: [] }), /empty/)
  assert.throws(() => validateSources([], campus), /manifest/)
  assert.doesNotThrow(() => validateSources(JSON.parse(readFileSync('public/data/sources.json', 'utf8')), campus))
})
test('validator rejects bad rings, coordinates, duplicate entries and references', () => {
  const invalid = fixture()
  invalid.buildings[0].geometry = { type: 'Polygon', coordinates: [[origin, geo([1, 0]), geo([0, 1]), geo([1, 1])]] }
  assert.throws(() => validateCampus(invalid, true), /buildings/)
  invalid.buildings = fixture().buildings
  invalid.places.push(invalid.places[0])
  assert.throws(() => validateCampus(invalid, true), /places/)
  invalid.places.pop()
  invalid.places[0].buildingId = 'way/5353'
  assert.throws(() => validateCampus(invalid, true), /places/)
  invalid.places[0].buildingId = 'way/30'
  invalid.places[0].point = [191, Infinity]
  assert.throws(() => validateCampus(invalid, true), /places/)
})
test('validator rejects conflicting topology and routable private paths', () => {
  const first = path('1', [[0, 0], [25, 0]], ['1', '2'])
  assert.throws(() => validateCampus(fixture([first, path('2', [[10, 0], [45, 0]], ['2', '3'])]), true), /paths/)
  assert.throws(() => validateCampus(fixture([path('2', [[0, 0], [25, 0]], ['1', '2'], { access: 'private' })]), true), /paths/)
})
test('crossing segments on different levels remain disconnected without a shared OSM node', () => {
  const graph = new WalkingGraph(fixture([
    path('1', [[-100, 0], [0, 0], [100, 0]], ['1', '2', '3']),
    path('2', [[0, -100], [0, 0], [0, 100]], ['4', '5', '6'], { layer: '1' }),
    path('3', [[0, 100], [0, 145]], ['6', '7']),
  ]))
  assert.match((graph.route(endpoint(-90, 0), endpoint(0, 130)) as {error: string}).error, /No connected/)
})
test('shared OSM node joins paths at the matching geometry', () => {
  const graph = new WalkingGraph(fixture([
    path('1', [[-100, 0], [0, 0], [100, 0]], ['1', '2', '3']),
    path('2', [[0, -100], [0, 0], [0, 100]], ['4', '2', '6'], { steps: true }),
  ]))
  const result = graph.route(endpoint(-80, 0), endpoint(0, 70))
  assert.ok('route' in result)
  equalWithin(result.route.length, 150)
  assert.equal(result.route.stairs, true)
  assert.ok(result.route.instructions.some(i => i.text.includes('steps')))
})
test('temporary snaps on one-way segment honor permitted direction', () => {
  const graph = new WalkingGraph(fixture([path('1', [[0, 0], [100, 0]], ['1','2'], {direction:1})]))
  const result = graph.route(endpoint(17, 0), endpoint(83, 0))
  assert.ok('route' in result)
  equalWithin(result.route.length, 66)
  assert.ok('error' in graph.route(endpoint(83, 0), endpoint(17, 0)))
})
test('closed nodes and private paths cannot connect components', () => {
  const d = fixture([
    path('1', [[-70, 0], [-50, 0], [0, 0], [50, 0], [70, 0]], ['6','1','2','3','7']),
    path('2', [[-50, 0], [10, 35], [50, 0]], ['1','5','3'], { access:'private', walkable:false }),
  ])
  d.blockedNodes = ['2']
  const graph = new WalkingGraph(d)
  assert.match((graph.route(endpoint(-65, 0), endpoint(65, 0)) as { error: string }).error, /No connected/)
})
test('shortest route agrees with exhaustive independent path distance', () => {
  const d = fixture([
    path('1', [[0, 0], [25, 0], [75, 0], [100, 0]], ['1','2','3','4']),
    path('2', [[25, 0], [50, 60], [75, 0]], ['2','5','3']),
    path('3', [[25, 0], [50, -40], [75, 0]], ['2','6','3']),
  ])
  const alternatives = [[1,2,3,4],[1,2,5,3,4],[1,2,6,3,4]]
  const coordinates = new Map(d.paths.flatMap(p => p.nodes.map((n, i) => [Number(n), p.points[i]] as const)))
  const distanceByNodes = (nodes: number[]) => nodes.slice(1).reduce((sum, n, i) => sum + haversine(coordinates.get(nodes[i])!, coordinates.get(n)!), 0)
  const result = new WalkingGraph(d).route(endpoint(0, 0), endpoint(100, 0))
  assert.ok('route' in result)
  equalWithin(result.route.length, Math.min(...alternatives.map(distanceByNodes)))
  equalWithin(result.route.seconds, result.route.length / walkingSpeed)
})
test('snap maximum, same-point route, and blocked-through-building connectors', () => {
  const d = fixture()
  const graph = new WalkingGraph(d)
  assert.ok('error' in graph.route(endpoint(20, 70, 30), endpoint(60, 0)))
  const zero = graph.route(endpoint(45, 0), endpoint(45, 0))
  assert.ok('route' in zero)
  equalWithin(zero.route.length, 0)
  d.paths = [path('2', [[-140, -140], [-95, -140]], ['4','5'])]
  assert.equal(new WalkingGraph(d).nearestPoint(geo([-115, -115]), 40), undefined)
})
test('verified shared entrance snaps to its real node', () => {
  const d = fixture([path('1', [[-130, -125], [-145, -125], [-145, -100]], ['1','2','3'])])
  d.entrances = [{ id:'node/1', point: geo([-130, -125]), sourceIds:['osm'] }]
  d.places[0].entranceId = 'node/1'
  const result = new WalkingGraph(d).route({ type:'place', place:d.places[0] }, endpoint(-145, -100))
  assert.ok('route' in result)
  equalWithin(result.route.length, 40)
  assert.equal(result.route.approximate, false)
})
test('street movement remains on mapped ground-level paths', () => {
  const graph = new WalkingGraph(fixture())
  equalWithin(distance(local(graph.moveAlong(geo([2, 0]), geo([5, 2]))), [5, 0]), 0)
  equalWithin(distance(local(graph.moveAlong(geo([2, 0]), geo([5, 12]))), [2, 0]), 0)
})
test('preview position stays on the measured route and clamps at the endpoint', () => {
  const route = [geo([0, 0]), geo([0, 30]), geo([30, 30])]
  assert.ok(nearestOnSegment(local(routePosition(route, 41, origin).point), [0, 30], [30, 30]).gap < 1e-6)
  assert.deepEqual(routePosition(route, 150, origin).point, route[2])
})
for (const [a, b, expected] of [
  ['Main Gate', 'Lecture Hall Complex', 509],
  ['Kumaon Hostel', 'Central Library', 1034],
  ['Bharti Building', 'School of Information Technology', 56.4],
] as const) {
  test(`real walking route: ${a} to ${b}`, () => {
    const items = [a, b].map(name => ({ type: 'place' as const, place: campus.places.find(p => p.name === name)! }))
    const graph = new WalkingGraph(campus)
    const forward = graph.route(items[0], items[1]), reverse = graph.route(items[1], items[0])
    assert.ok('route' in forward && 'route' in reverse)
    const polyline = forward.route.points.slice(1).reduce((acc, p, i) => acc + haversine(forward.route.points[i], p), 0)
    equalWithin(forward.route.length, expected, 2)
    equalWithin(polyline, forward.route.length, .1)
    equalWithin(reverse.route.length, forward.route.length, .01)
  })
}
test('restricted real gate is discoverable and excluded from route endpoints', () => {
  const gate = campus.places.find(p => p.name.includes('Mehrauli Gate'))!
  assert.ok(gate.restricted)
  const result = new WalkingGraph(campus).route({type:'place', place:gate}, {type:'place',place:campus.places[0]})
  assert.match((result as {error:string}).error, /access restrictions/)
})
test('aliases, normalization, typo ranking, category filter and unnamed office', () => {
  const index = indexCampus(campus)
  assert.equal(normalize(' DÉlhi —  Main! '), 'delhi main')
  assert.equal(search(index, 'LHC')[0].name, 'Lecture Hall Complex')
  assert.equal(search(index, 'libray')[0].name, 'Central Library')
  assert.equal(search(index, 'LHC', new Set(['hostel'])).length, 0)
  assert.equal(search(index, 'Rajdhani')[0].category, 'food')
  assert.equal(search(indexCampus(fixture()), 'Fixture Faculty')[0].person?.publishedOfficeRoom, null)
  assert.equal(search([{...index[0],id:'B'},{...index[0],id:'A'}],index[0].name)[0].id,'A')
})
test('malformed share state and unsafe source URLs are excluded', () => {
  const index = indexCampus(campus)
  const url = new URL('https://example.com/map/?place=bad&from=way/44408525&view=nope&filters=food,nonsense')
  const data = readState(url, index)
  assert.equal(data.place, undefined)
  assert.equal(data.start, 'way/44408525')
  assert.equal(data.mode, '3d')
  assert.deepEqual([...data.filters], ['food'])
  const encoded = writeState(url, {...data, mode:'2d', place:'way/272259457'})
  assert.equal(encoded.searchParams.get('view'), '2d')
  assert.equal(encoded.searchParams.get('place'), 'way/272259457')
  assert.equal(safeUrl('javascript:alert(1)'), undefined)
  assert.equal(safeUrl('https://user@example.com'), undefined)
})
test('GPS watcher handles denied, unavailable, timed out, stale and ignores callbacks after cleanup', () => {
  let success!: PositionCallback
  let failure!: PositionErrorCallback
  let removed = 0
  const messages: string[] = []
  const fixes: Point[] = []
  const clock = 1_000_000
  const stop = trackLocation({
    watchPosition(ok, error) { success = ok; failure = error!; return 7 },
    clearWatch(id) { removed = id },
    getCurrentPosition() {},
  }, fix => fixes.push(fix.point), m => messages.push(m), () => clock)
  const point = (timestamp: number) => ({ timestamp, coords: {latitude:28.55,longitude:77.2,accuracy:30} }) as GeolocationPosition
  success(point(clock - 30_000))
  success(point(clock))
  failure({code:1} as GeolocationPositionError)
  failure({code:2} as GeolocationPositionError)
  failure({code:3} as GeolocationPositionError)
  stop()
  success(point(clock + 1))
  assert.deepEqual(fixes, [[77.2,28.55]])
  assert.equal(removed, 7)
  for (const message of ['stale','denied','unavailable','timed out']) assert.ok(messages.some(m => m.includes(message)))
})

test('Delhi sunlight rises to the east and sets to the west on the fixed review date', async () => {
  const {solarDirection} = await import('../src/map/solar.ts')
  const date = new Date('2026-11-26T12:00:00+05:30')
  const point: [number,number] = [77.19,28.54]
  const morning = solarDirection(point,9,date)
  const evening = solarDirection(point,16,date)
  const night = solarDirection(point,20,date)
  assert.ok(morning.east > 0 && morning.up > 0)
  assert.ok(evening.east < 0 && evening.up > 0)
  assert.ok(night.up < 0)
})

test('the LHC setback keeps both courtyard rings and the mapped ground line', async () => {
  const {lectureHallSections} = await import('../src/map/landmark-volume.ts')
  const lhc = campus.buildings.find(b=>b.appearance==='lhc')
  assert.ok(lhc)
  const sections = lectureHallSections(lhc)
  assert.ok(sections)
  assert.deepEqual(sections.lower,(lhc.geometry as {coordinates:typeof sections.lower}).coordinates)
  assert.deepEqual(sections.upper.slice(1),sections.lower.slice(1))
  assert.ok(sections.upper[0].length<sections.lower[0].length)
  assert.equal(campus.places.find(p=>p.buildingId===lhc.id)?.name,'Lecture Hall Complex')
})
