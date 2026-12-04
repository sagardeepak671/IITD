# Hauz Khas terrain and free-roam evidence

This records the initial Copernicus checkpoint. See [the current GEDTM30 source and accuracy controls](GEOGRAPHIC_ACCURACY.md) for the production dataset.

## Movement

The old `src/game/world.ts` required a path corridor or a selected land polygon in `PlayWorld.ground()`; `PlayWorld.slide()` dropped motion when this returned undefined. The browser baseline in `artifacts/terrain/baseline.json` records the resulting stalls and the unobstructed sports control. Ground support now comes from the continuous heightfield over the campus and its context. The physical controller uses a 60 Hz fixed step with a 0.28 m planar body radius, horizontal obstacle checks and vertical gravity. It slides at collisions, limits steep climbs, handles small descending slopes, and restores the last safe pose on a failed support or penetration check. Flying over an obstacle and entering an unmodeled building are outside the controller's scope. The path graph still supplies directions and NPC paths. Graze a road edge or leave a route without any player projection. Existing saved horizontal poses use the same coordinates and pick up the current ground height on restore.

The stored movement replays use real atlas coordinates from the old browser run. `artifacts/terrain/replay.json` lists start, intermediate and final poses, sampled supporting ground, requested horizontal movement, blocked feature when present, and distance to the nearest mapped road edge. A positive road-edge distance means the avatar is outside the mapped strip. The terrain tests also drive arbitrary camera-relative input, route guidance, diagonal movement, road-to-open-ground-to-road and off-road save/reload. A separate 390×844 touch replay covered 6.84 m, crossed onto the lawn, climbed 0.29 m, then decelerated to 0 after pointer cancellation. The browser baseline and new captures are taken near the same academic spawn. Heading and display DPI may differ.

## Provenance

| Input | Coverage and limits |
| --- | --- |
| Copernicus GLO-30 Public, AWS COG 2021 release | Delhi tile N28 E077, cached with SHA-256 `a8e69d432869bf85a63b7cfcaa61b5a770c7705125b3cfde9b892d65dfed98b4`. WGS 84 horizontal coordinates and orthometric metres in EGM2008 (EPSG:3855). The native pixel spacing in Delhi is 27.13 m east × 30.89 m north. |
| OpenStreetMap campus snapshot | Hauz Khas boundary way 283148869 and surrounding features from snapshot 2026-11-26T01:45:47Z. Landscape layer generated from the validated local Overpass cache. New bounded endpoint attempts timed out and returned HTTP 406 respectively. |
| Footpath.ai Delhi survey | Survey describes the wider IIT Delhi and JNU area. The vendor offers exports under a separate license. No survey records or imagery were imported. |
| Independent bare-earth elevations | No campus survey or licensed reference checks were available for this build. Datum and geometric alignment were verified with source metadata and browser/test geometry. Vertical accuracy on site remains unmeasured. |

The Copernicus tile has **1,464 native sample centers** inside the campus and **zero nodata** in the campus and requested source window. Raw in-campus DSM elevations range from **222.59 to 244.16 m**. Estimated ground inside campus ranges from **225.06 to 244.68 m**. The raster includes structures and vegetation. The builder masks 246 in-campus native sample centers under mapped buildings, woods or water, fills skips with bounded inverse-distance weighting, limits isolated outliers within a local median envelope, and resamples with 8 m node spacing. The 8 m grid adds render samples, without increasing source measurement resolution. Context extends at least 176 m from the boundary extent. There is no vertical exaggeration.

The local projection uses the original campus origin [77.18978, 28.54487] and axes X east, Y up, Z south. Heights are centimeter-encoded relative to 233.80 m EGM2008. Roads and land-cover polygons are clipped against the triangles of the same grid used for physics. Tests raycast through surface and overlay interiors and across cell seams. Foundations use perimeter elevations and extend down to the mesh; buildings remain upright. The route ribbons, route preview, GPS markers, trees, furniture, existing NPCs and wildlife sample the same elevation convention. Represented paths and roads are ground drapes; bridge decks and building passages still require independent floor geometry. Low road-surface offsets are render layers, and this phase adds no surveyed curb or stair risers.

**Copernicus attribution**

produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved

[Copernicus GLO-30 license](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf) · [Provider metadata](https://registry.opendata.aws/copernicus-dem/) · [OpenStreetMap ODbL](https://www.openstreetmap.org/copyright) · [Footpath.ai licensing](https://footpath.ai/pricing)

## Mapped features and approximations

The imported OSM landscape registry contains **90 mapped records** including 28 benches, 18 crossings, 13 waste baskets, 11 bus stops, 10 tree-row lines, 5 bicycle parking points, 2 fence ways, 1 standalone wall, 1 fountain and 1 street lamp. The OSM campus outline was excluded from physical barrier generation. One mapped step path remains in the route data and is represented at terrain grade. Points and line vertices keep their geographic coordinates. Default prop dimensions, crosswalk striping and barrier height/thickness are approximate where source tags are absent. Tree rows support **143 inferred trees**, distinct from the **885 illustrative trees** placed by the earlier landscape generator. The snapshot contains **zero mapped individual campus tree points**. Tree-row locations are mapped while individual positions and heights are inferred. Counts describe delivered features and do not estimate the fraction of real campus features covered.

Water remains non-playable. The existing build had a mapped pool outline and illustrative coping, but no swimming controller. The unverified pool deck, depth, stairs and access, and the approximately 2.4 m variation in coarse DSM-based corner elevations prevent a trustworthy pool grade or entry model. Prioritize survey-grade public entrance and rim heights, measured stairs and ramps, and corroborated fence openings. Optional versioned spot corrections accept EGM2008 heights, evidence URLs, bounded influence radii and surveyed or official confidence. Corrections stay separate from raw inputs.

## Reproduce

From the repository root, keep the original tile and OSM cache under `data/raw`. The runtime assets and offline worker require no live elevation APIs. Local development uses `npm run dev`. Production uses `npm run build` and the existing Pages workflow or static HTTPS hosting.

```sh
mkdir -p data/raw
dem_url='https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N28_00_E077_00_DEM/Copernicus_DSM_COG_10_N28_00_E077_00_DEM.tif'
if [ ! -s data/raw/dem-delhi.tif ]; then
  curl --fail --location --retry 1 --max-time 60 "$dem_url" -o data/raw/dem-delhi.download &&
  mv data/raw/dem-delhi.download data/raw/dem-delhi.tif
fi
python3 -m venv .terrain-venv
.terrain-venv/bin/pip install rasterio==1.4.3
.terrain-venv/bin/python scripts/build_terrain.py --product copernicus --report-folder artifacts/terrain
python3 scripts/build_landscape.py
npm test
npm run build
CAMPUS_HARDWARE_CHROME=1 npm run e2e
```

The builder accepts `--input`, `--source-url`, `--accessed` and `--corrections`. For a bounded OSM supplement, use `scripts/landscape.overpass` and pass the downloaded file via `--supplement`. The normal refresh rebuilds landscape geometry from its staged OSM snapshot and validates the terrain against the same origin and boundary before publication. The app displays the flat fallback explicitly in Data & sources if terrain fails to load or validate. The normal release build requires passing terrain and landscape validation.

For the screenshot and motion replay, serve the production project subpath and run `CAMPUS_CAPTURE_URL=http://127.0.0.1:4197/iitd-3d-campus-kit/ node --experimental-strip-types scripts/capture-terrain.mjs`. The terrain build emits `dem-report.json` (source, checksum and east–west and north–south profiles) and `elevation.svg` (elevation and hillshade). The raw tile URL is in `terrain.json` and the build script. Archive an original download before supplying replacement inputs.

## Completion gates

| Gate | Status | Evidence and remaining work |
| --- | --- | --- |
| 1 · Free roam | PASS | Real browser input crossed from path to open ground with guidance active, moved diagonally, restored off-road, and left and rejoined a road near Rose Garden. The six-second replay also covered the hostel, café junction and sports sites. The final sports walk stopped at the visible practice net. A separate sprint replay and screenshot verified obstruction and camera clearance after the final camera adjustment. Building holes, thin-wall sprint and terrain seam behavior are exercised by tests. |
| 2 · Geographic terrain | PASS for coarse relief | Licensed, measured source tile with deterministic output and matching render/physics triangles. Survey-grade vertical checks and micro-terrain remain open. |
| 3 · Landscape detail | PARTIAL | The existing OSM cache yielded 90 aligned records. Fresh Overpass retrieval failed. Individual trees, dimensions, gate openings, micro-terrain and broader features need updated public mapping or permissioned survey. |
| 4 · Gameplay integration | PARTIAL | Production regressions passed for supported map, route, offline, GPS mock, camera, crowd, sports, seating and touch. Separate bridge support, stairs and swimming remain open. |
| 5 · Quality and performance | PARTIAL | Reviewed desktop captures, terrain diagnostics and emulated touch. Timed a 150-frame play trace on Chrome 158, Apple M4 Metal, 1440×900 CSS at DPR 2. p50 and p95 were 16.7 ms, with zero page errors and 146 calls / 614,563 triangles in the sampled frame. The production 45-frame zoom regression sample had 16.7 ms p50 and p90. Physical-phone and isolated physics timing remain unmeasured. |

Next implementation begins at the first partial gate. Acquire permissioned public grade/access measurements around the covered stair and one bridge, enter dated corrections, then validate the rendered walking surfaces, obstacles and level transitions against field evidence. Verify the pool rim, deck and supported exits before implementing interactive water.
