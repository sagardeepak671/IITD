# Production visual review

The [Delhi before-and-after sheet](../artifacts/visual-review/delhi-before-after.jpg) shows four representative states. The [contact sheet](../artifacts/visual-review/contact-sheet.jpg) covers all 24 application captures. The [local side-by-side](../artifacts/visual-review/comparison-local.jpg) compares the pinned reference and Delhi using uniformly reduced previews with captions. It is local QA material outside the static app output. The originals in [after](../artifacts/visual-review/after/) contain the full 2880 × 1800 desktop pixels. [Baseline captures](../artifacts/visual-review/baseline/) come from the prior verified renderer at the same CSS viewport. The baseline comparable-place cameras predate the named presets, so a pixel-matched A/B across every camera is pending.

The browser captured the current pinned Kanpur app via localhost. An attempt to use the live host timed out waiting for its settings control. The pinned version was used for the same desktop viewport and DPR with adjusted review clocks and comparable campus contexts. The reference walk capture awaited entry and camera settling before the screenshot. Camera height and apparent scale differ across some image pairs.

## Reproduce

1. Run `npm run build` and `npm run preview -- --host 127.0.0.1 --port 4173 --base /iitd-3d-campus-kit/`.
2. Run `node scripts/capture-visual-review.mjs` with Chrome installed. `CAMPUS_CAPTURE_URL` overrides the base URL. Reload to exit the test preset.
3. The `visual` query parameter selects a named camera and fixes the Delhi date to 26 November 2026, lighting clock, clear weather, High quality and stationary decorative actors. `clean=1` hides HUD and labels for geometry inspection. `card=1` opens the relevant details. Time and quality choices in a preset do not overwrite saved preferences.

[Named states and buffer measurements](../artifacts/visual-review/after/measurements.json) · [Pinned source audit](reference-audit.md) · [Landmark cards](landmark-models.md)

## What the pairs show

| Pair | Reference observations | Delhi observations |
| --- | --- | --- |
| Academic overview | Dense tree rows, varied earth and red-brick palettes, road edge definition, unobtrusive chips | A clearer hierarchy between roads and paths, sunlight direction and differentiated façades. Green space is less varied and controls remain more prominent |
| Academic close | Fine window grids, clearly different roof types, selectively placed structures, foliage around walkways | Frame-and-mullion rhythms, quieter roofs and the LHC setback. The larger surrounding academic blocks still have simpler massing |
| Academic top-down | Dense planting, multiple pavement layers, ordered labels, rooftop equipment | Same trees, roads and roof geometry as 3D. North-up is clear, with fewer distinct paved and planted layers |
| Night | Cool silhouettes, many warm room lights, local pools and readable labels | Window-aligned warm emission and path-side pools read independently. Roofs and secondary roads are darker at the wide zoom |
| Walk | Angular street-level planting, layered openings, paving at entries, compact controls | Windows, masonry and paving stay defined at eye height. Building entries, planted edges and furniture need more detail |

## Acceptance rubric

| Dimension | Gate | Evidence and remaining gap |
| --- | --- | --- |
| Sharpness | PASS | [Day street](../artifacts/visual-review/after/N-street-day.jpg) and [academic 2D](../artifacts/visual-review/after/L-academic-2d.jpg) resolve window frames and paving at 2× DPR with 4× MSAA |
| Colour and light | FAIL | [Afternoon](../artifacts/visual-review/after/A-academic-overview.jpg) and [mid-morning](../artifacts/visual-review/after/B-main-clean.jpg) show distinct cast and contact shadows. Terrain still reads as simpler contiguous colour areas. Next add sourced court and paved land-cover boundaries |
| Facade quality | FAIL | [LHC](../artifacts/visual-review/after/C-lhc-clean.jpg) and [Bharti](../artifacts/visual-review/after/D-bharti.jpg) are differentiated. Repeated bay rhythm remains obvious on the surrounding secondary blocks |
| Silhouettes | FAIL | LHC terrace is visibly distinct. Academic Complex East/West and most hostels need evidence-backed section models |
| Roof and small details | FAIL | Fewer generic roof boxes and more restrained roof material. Roof features and individual entries still need reference views |
| Landscape | FAIL | [Hostel](../artifacts/visual-review/after/E-hostel-overview.jpg), [residential](../artifacts/visual-review/after/F-residential.jpg) and [sports](../artifacts/visual-review/after/G-athletics.jpg) show mixed canopies and grounded planting. Street and landscape layers remain sparser in several zones |
| Infrastructure | FAIL | [Walking](../artifacts/visual-review/after/N-street-day.jpg) resolves asphalt, paving, curb edges and building clearance. Door approaches, marked crossings and furniture are sparse |
| Night | FAIL | [Close](../artifacts/visual-review/after/I-academic-night.jpg) and [street](../artifacts/visual-review/after/J-street-night.jpg) show aligned window lights and separate warm pools. The full-campus scene loses detail in darker areas |
| 2D | PASS | [Wide](../artifacts/visual-review/after/K-campus-2d.jpg), [detail](../artifacts/visual-review/after/L-academic-2d.jpg) and [route](../artifacts/visual-review/after/M-route-2d.jpg) retain the detailed world, north-up alignment and route readability |
| Composition and interface | FAIL | [Default](../artifacts/visual-review/after/A-academic-overview.jpg) centers a useful district. Explore still occupies significant space in [landscape touch](../artifacts/visual-review/after/O-mobile-landscape.jpg) |
| Consistency | FAIL | Small buildings use finer windows and stable colour variants. Their entry and silhouette detailing remains thinner than the academic showcase |
| Product and performance | PASS on tested hardware | Production tests cover route, 2D, WebGL loss, GPS mocks, sharing, touch and offline navigation. Physical mobile hardware and wider GPU coverage are pending |

## Verification

The production build, 33 unit/integration tests and 20 Chrome browser tests passed. The last landscape-only control placement change was rebuilt and tested by tapping both view modes at 844 × 390. The 24 capture pass at High quality recorded 4× MSAA and a 2880 × 1800 desktop buffer. Chrome 158 on Apple M4 Metal measured 16.7 ms median and p90 across 90 settled zoom intervals, with 407 render calls and 354,876 triangles in the reported frame. The capture run recorded zero browser errors. Mobile screenshots and touch checks used browser emulation.
