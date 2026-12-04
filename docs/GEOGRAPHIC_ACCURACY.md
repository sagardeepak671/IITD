# Geographic accuracy and altitude

Open **Data & accuracy** in the map. Choose **Inspect elevation** and click the map, or choose **Read map center** for keyboard access. The walk HUD shows the same modeled ground elevation under the player while inspection is active. All views round the estimate to metres and identify EGM2008. The local zero-plane fallback omits absolute elevations. **2D hillshade and 5 m contours** uses the same terrain triangles as the 3D world. The OSM attribution remains in the map footer.

The mapped-geometry filter hides added architectural detail, equipment, inferred trees and decorative planting in map views. Building shell massing and most heights are still estimates. The vegetation toggle additionally hides approximate planting in walk mode. Inferred and decorative vegetation no longer creates solid trunk collisions. The mapped fence toggle applies to map views. Visible fences and their colliders remain in play. NPCs and ambient activity are simulations.

## Source register

| Source | Use in this revision |
| --- | --- |
| [GEDTM30 publisher and license](https://doi.org/10.5281/zenodo.18887460) · [OpenTopography metadata](https://portal.opentopography.org/datasetMetadata?otCollectionID=OT.082025.4326.1) | OpenGeoHub v1.2.0, CC BY 4.0. Downloaded both height and tree-model spread from the publisher's GeoTIFFs using HTTP range reads clipped to the Delhi neighborhood. WGS84 horizontal CRS and EGM2008 orthometric heights. Nominally 30 m, locally 27.13 m east × 30.89 m north. |
| [Copernicus GLO-30](https://doi.org/10.5270/ESA-c5d3d65) | Existing 2021 AWS COG remains the EGM2008 surface-model comparator and can be regenerated explicitly. GEDTM30 includes Copernicus among its inputs, so agreement is source consistency and cannot establish independent ground accuracy. |
| [NASA merged NASADEM guide](https://lpdaac.usgs.gov/documents/2237/NASADEM_User_Guide_V13.pdf) | Candidate with EGM96 vertical reference. No independent comparison or geoid conversion was performed. |
| [Bhuvan CartoDEM](https://bhuvan-app3.nrsc.gov.in/data/download/index.php) | Candidate. Access, datum and redistribution for a suitable Delhi tile were not independently established. |
| [Sentinel-2 L2A data access and terms](https://registry.opendata.aws/sentinel-2-l2a-cogs/) · [Captured STAC item](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2C_43RGM_20250408_0_L2A) | The 2025-04-08 Sentinel-2C scene supports an offline broad land-cover comparison. Raw imagery is outside the public bundle. Contains modified Copernicus Sentinel data (2025). |
| [OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright) · [IIT Delhi public campus tour](https://international.iitd.ac.in/campus-tour/screen-5/) | Hauz Khas boundary way 283148869 and cached geometry dated 2026-11-26T01:45:47Z. New bounded queries returned HTTP 406 and timed out. The tour supports public landmark identity, including Main Building, Central Library, Lecture Hall Complex, Bharti School and the swimming pool. Campus-tour images were not redistributed or used as survey measurements. |
| [Footpath.ai export terms](https://footpath.ai/pricing) | Public survey lead. Licensed export is separate and no records were imported. No private survey, orthophoto, or survey-grade local control was acquired. |

## Measurements and audit

- **1,464** native GEDTM30 pixel centers lie inside the mapped boundary. **Zero** nodata pixels in the campus sample and processed source window. Native range **223.30–242.60 m**. Resampled in-boundary grid-node range **223.42–244.00 m**, with median **230.82 m**. The higher mesh endpoint is an interpolated in-boundary node near native samples that can straddle the boundary. Compare these ranges separately.
- Model spread in campus has **0.95 m median** and **2.27 m p95**. That spread measures disagreement among the model's trees. It is not field error or a survey confidence bound. Copernicus nearest-native DSM minus prepared ground has **+1.35 m median**, **−0.65 m p05**, and **+3.66 m p95**. Positive differences alone cannot establish roof or canopy height.
- The 17 sample rows include spatial strata and both modeled extrema. Terrain differences use the documented source registration and datum. The north–south and west–east profiles use the two centerlines of the buffered terrain. The derived median slope is **5.12%** across campus grid nodes and reflects global-model relief. Individual walkway and ramp grades require ground observations.
- The Sentinel-2 comparison used red and near-IR at 10 m, with the 20 m scene classification aligned by nearest neighbor. The observation yielded **12,212 usable campus pixels**, a median NDVI of **0.49** across OSM green masks and **0.20** across building footprints. This supports broad land-cover separation. One dated scene, pixel mixing, shadows and seasonal change limit inference. No tree centers, walls or positional corrections were derived from it.
- The prior ground was Copernicus-based and already drawn at 1:1. The audit found a separate **1.28× building height multiplier**, highest-perimeter foundation selection, a hidden plane hit on terrain-ray miss, and ground drapes for bridges, tunnels and pool surface. Building bodies now use the dataset heights at **1:1** and a 65th-percentile perimeter anchor with exposed foundation skirts. Terrain misses no longer produce a spurious flat-plane reading where a real grid is active. A bridge or tunnel with unknown deck grade is shown only as plan geometry in the optional 2D accuracy views. The pool has a mapped plan and outline, without a modeled basin, water level or swim mode.
- The app retains the documented local tangent approximation shared by the runtime and builder, centered on [77.18978, 28.54487]. It uses X east, Z south and Y up. Migrating the complete atlas to a UTM-transverse grid would change all saved local coordinates. Sentinel is imported from EPSG:32643 and matched to WGS84 vector geometry during comparison. The published terrain samples are resampled once to 8 m nodes, encoded as signed centimetres above or below **H0 = 233.80 m EGM2008**, and sampled using the same triangle diagonals as the mesh. No slope or elevation exaggeration is applied.

Evidence files are under `artifacts/accuracy/`. `dem-report.json` contains checksums, quantiles and profiles. `elevation.svg` plots the terrain and DSM residuals. `profiles.svg` shows the cross sections, `samples.csv` contains point checks, and `sentinel-ndvi.png` shows the broad index and the white campus boundary.

## Local corrections and reproduction

Open **Local survey notes** to record a point or line. Start from an inspected coordinate or enter longitude and latitude, optionally add an existing OSM ID, and include source, date, measurement method, confidence and accuracy in metres. Ground control uses EGM2008, and step notes use relative metres. Preview draws a local mark on the map. Save keeps records in browser storage. GeoJSON export and validated import preserve geometry and provenance. Import does not publish or edit the production layer. Verified ground-control observations can be used at build time with `--corrections`. Surveyed or official entries require evidence and a declared error of up to 2 m for that import path. The remaining vector corrections are review drafts.

```sh
python3 -m venv .terrain-venv
.terrain-venv/bin/pip install rasterio==1.4.3
.terrain-venv/bin/python scripts/acquire_gedtm.py
.terrain-venv/bin/python scripts/build_terrain.py
.terrain-venv/bin/python scripts/review_land_cover.py
npm test
npm run build
CAMPUS_HARDWARE_CHROME=1 npm run e2e
```

The acquisition command reuses its cached Delhi windows. The build's optional comparison uses `data/raw/dem-delhi.tif`. An earlier copy of the Copernicus-prepared grid is in `artifacts/accuracy/previous-terrain.json`. To use the older source explicitly, pass `--product copernicus --report-folder artifacts/terrain` and rebuild. `npm run dev` serves the local app. Serve `dist/` statically or use the prepared GitHub Pages workflow. Runtime navigation and terrain are bundled for offline use after initial caching.

## Remaining checks

Actual public entrance, wall opening, stair, bridge, and pool deck levels need authorized survey control. No separate multi-level physics or swimming is claimed. Terrain and gameplay tests cover exact mesh-height alignment, off-road routes, moving and restoring on natural ground, slopes, jump and narrow barriers. Survey-grade validation, real handset performance and architectural measurement remain open. Priority is an independently leveled public walking transect with the datum and error recorded, plus one documented stair and one bridge deck clearance before adding their separate surfaces.
