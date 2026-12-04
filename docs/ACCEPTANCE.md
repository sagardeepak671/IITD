# Release acceptance checklist

Record actual commands and results in STATUS.md, with pass/fail/not-run. A checkbox is not evidence. Do not call a build a finished campus if real data, coverage or navigation remains unverified.

| Gate | Evidence to produce |
|---|---|
| Data acquisition | Real nonempty OSM extract, verified campus boundary, timestamp and checksum, valid source manifest, license attribution; separate test fixtures. |
| Coverage | Counts and unresolved entries for landmarks/hostels, sources for names and offices, estimated vs verified heights, no invented records. Review official lists and source dates. |
| Geometry | Polygon and multipolygon holes, footprints, parts, world-axis projection, visible real roads/paths and fit-to-campus; screenshot of overview and priority landmarks. |
| Search | Exact/alias/fuzzy matches from actual dataset; no results and ambiguous names; keyboard controls; selection locates real geometry. |
| Place details | Correct name/category/source, missing fields handled; share link reload and browser history. |
| Routes | Test real gate-to-LHC, hostel-to-library, and academic-to-academic where verified; route follows graph and access constraints; distances checked independently, ETA consistent, reverse/swap/no route and snap bounds. If a pair isn't supported, document missing data rather than force connection. |
| GPS | Granted/denied/timeout/outside-campus/low accuracy; simulated browser GPS clearly marked in tests; no fake live state, watch stopped on exit; HTTPS/localhost behavior. Real device field check is optional but disclose whether done. |
| Preview/walk | Actual route polyline preview play/pause/resume/stop, street-level collision/bounds and return to map, touch/keyboard support, reduced motion. |
| Views | Day/night/auto, 2D/3D, reset north, angle lock, zoom/pan/orbit, responsive filters, quality setting. |
| Mobile | 375x667, 390x844, tablet 820x1180, desktop 1440x900 or equivalent; no overflow, reachable controls, touch targets, keyboard/screen-reader alternatives. |
| Error/fallback | WebGL failure with functional 2D/catalog fallback, missing optional asset, corrupt/missing data, stale cache, no internet for optional sources, no path. |
| Performance | Record device/browser, cold load/build bytes, representative FPS or frame timings, no obvious leak after repeated camera/mode switches. Optimize measured bottlenecks. |
| Deployment | Clean install, typecheck/lint/unit/browser tests, successful prod build and subpath served locally. Workflow ready; claim public deployment only after actual authorized verification. |

## Unit/integration test minimum
- Projection round-trip, known coordinate displacement and haversine comparison; rings/holes, invalid polygon, duplicate IDs, height parsing/default markers.
- Topological crossing vs actual junction, one-way foot restriction, private path exclusion, disconnected graph, A* cost vs Dijkstra, same origin/destination, route length and ETA, entrance/segment snapping and maximum distance.
- Search normalization/aliases/ties, missing faculty room, category filters, malformed share URL, GPS denial/cleanup and stale fix, mode transitions, data validator rejecting fixtures and empty dataset.
- Browser E2E: map load and selected building, search, route, preview, GPS mock, map mode, night, filters, share/reload, mobile bottom sheet, keyboard and no WebGL. Collect actual errors and screenshots for inspection.

## Release notes must state
Implemented and tested features, source date/coverage and uncertainty, unsupported locations/features, exact run/deploy instructions, data/asset licensing, remaining manual checks. Do not state exact architecture or GPS accuracy that was not field-verified. User should not need to provide photos or manually assemble data before first real working version, if public sources are accessible.
