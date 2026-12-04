# Data contract and quality rules

Use a versioned, typed schema (examples below are field definitions, not actual IITD records). Raw inputs must be reproducible, normalized outputs validated, overrides explicit. Keep IDs stable; do not use array indices as public place IDs.

| Entity | Required fields | Additional fields |
|---|---|---|
| Dataset | schemaVersion, generatedAt, sourceIds, origin, campusBoundary, buildings, paths, places, people | coverage, graph, areas, trees, metadata |
| Building | id, geometry (GeoJSON Polygon/MultiPolygon), sourceIds | name, aliases, category, heightM, heightStatus, levels, parts, modelAsset, entrances, appearanceStatus |
| Path | id, ordered coordinates and source node IDs, sourceIds, highway, access | foot, bridge, tunnel, layer, surface, steps, widthM, restrictions |
| Place | id, name, category, coordinates or linked building id, sourceIds, status | aliases, description, entranceId, photoAsset, fieldSources |
| Person | id, public name, department, sourceIds | buildingId, publishedOfficeRoom or null, directoryUrl |
| Source | id, URL, accessedAt, source type, license or unknown | commit, data timestamp, checksum, note |
| Override | targetId, field/patch, evidenceSourceIds, status, reason | checkedAt, previousValue |
| Graph node | id, local/world coordinates | original OSM node or temporary snap marker |
| Graph edge | from, to, lengthM, geometry, sourcePathId | restrictions, steps, cost, direction |

GeoJSON coordinates are [longitude, latitude]. Local conversion for this small area: use equirectangular projection with radians and origin latitude, or a validated projected CRS. Test inverse and compare sampled distances to haversine. World X=east, Y=up, Z=-north. Store meters consistently. Validate finite coordinates, legal bounds, closed rings, holes, valid IDs/references, positive height/length and correct source records. Support multipart polygons. Do not silently flatten holes or lose relation members. Report geometry repairs.

Confidence is per field when possible: `source_verified` (explicit published fact or supported OSM record; not necessarily field-surveyed), `estimated` (documented rule), `field_verified` (user survey), `unknown`. A location on a historic map does not establish current availability. Missing values are null/absent, not plausible guesses. Only evidence-backed walkable paths should be used for public routing. No private student data, restricted infrastructure or unit-level residence data.

Suggested public output: `public/data/campus.json`, `people.json`, `sources.json`, `coverage.json` plus downloadable derivative data and license notice. Keep raw OSM snapshots in data/raw, synthetic tests under tests/fixtures, and manual evidence-backed edits under data/overrides. If splitting databases, comply with ODbL and other source licenses. Never distribute unrelated third-party data without rights.

Release validator must reject empty/fixture datasets, nonfinite/out-of-range coordinates, missing provenance, duplicate IDs, bad references and invalid route graph. It should warn on estimated heights, unverified names, missing public entrances and disconnected areas rather than silently hallucinate fixes. Verify real campus scope before setting a release-ready flag.
