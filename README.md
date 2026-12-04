# IIT Delhi in 3D · Campus Atlas

An independent campus map for IIT Delhi in Hauz Khas. Explore mapped buildings in 3D or 2D, search for places and published faculty offices, and plan a walking route. The app runs in the browser from a local snapshot.

[Open the live campus map](https://sagardeepak671.github.io/IITD/) once deployed.

Choose **Explore on foot** to play as a simulated campus visitor, follow a route, meet fictional students or practice football. See the [gameplay controls and data notes](docs/GAMEPLAY.md). The campus uses GEDTM30 v1.2 modeled ground and supports off-road exploration. See the [elevation source register, comparison and regeneration commands](docs/GEOGRAPHIC_ACCURACY.md).

![IIT Delhi campus map in the browser](docs/campus-overview.png)

## Run locally

Requires Node.js 22.13 or newer, npm and Python 3.10 or newer.

```sh
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Search for **LHC**, or open **Directions** and choose **Main Gate** and **Lecture Hall Complex**. Use the map toolbar to zoom, fit the campus or enter street level. Drag to pan, use right-drag to rotate in 3D, and use the wheel or pinch to zoom. Press **/** to focus search and **Esc** to leave a preview or street level.

The browser prompts for location only after a location button is pressed. GPS requires HTTPS or localhost. Coordinates stay in memory during use. Share links can store a mapped place or named endpoints, map mode and filters.

## Checks and production preview

```sh
npm run lint
npm test
npm run build
```

`npm run lint` uses the strict TypeScript compiler. Playwright starts Vite Preview from `dist/` on port 4173 under `/iitd-3d-campus-kit/`. Start the same production preview manually with this command.

```sh
npm run preview -- --host 127.0.0.1 --port 4173 --base /iitd-3d-campus-kit/
```

Open [http://127.0.0.1:4173/iitd-3d-campus-kit/](http://127.0.0.1:4173/iitd-3d-campus-kit/). On HTTPS hosts and localhost, the production service worker caches the app and snapshot after the first successful visit. Offline navigation and routing work once that cache is ready. Public source links require connectivity.

The Pages workflow runs type checks, Python/TypeScript tests and a production build before deploying. To run production-browser tests locally, install Playwright Chromium with `npx playwright install chromium`, then run `CAMPUS_HARDWARE_CHROME=1 npm run e2e` with Google Chrome installed for reliable WebGL gameplay and frame-timing checks.

## Data and coverage

| Snapshot | Scope |
| --- | --- |
| OpenStreetMap, 26 November 2026 | Reviewed campus boundary [way 283148869](https://www.openstreetmap.org/way/283148869) |
| Geometry | 309 building footprints, 43 mapped areas, 241 road/path records |
| Search | 106 mapped places, 16 hostels, six CSE faculty offices with published rooms |
| Walking network | 24.92 km of eligible edges across seven weakly connected components |
| Landmarks | 19 of 20 checklist rows have at least one mapped match |

The exact East Campus shopping-complex location and some hostel identities are unresolved. Drinking water is mapped. Public toilets and laundry lack verified public listings in this extract. One building has an explicit OSM height, 24 use mapped floors to estimate height, and 284 use category estimates. Models use footprints and schematic heights, with reference-based colors at the Main Building, LHC and Dogra Hall. No campus tree nodes or building entrances connected to the walking graph were available in this extract. For those buildings, routes stop at the nearest eligible mapped path that can be reached from the footprint without crossing mapped obstacles. Route endpoints and access conditions still need an on-campus check. Street level is a rendered model.

The [coverage report](public/data/coverage.json), [source and checksum manifest](public/data/sources.json), and [campus database](public/data/campus.json) are also available from **Data & sources**. © OpenStreetMap contributors. The derived campus database is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See the [data license notice](public/data/NOTICE.txt) and [OpenStreetMap attribution](https://www.openstreetmap.org/copyright). The interface and icon are original. Third-party photos and logos are excluded from the build.

## Refresh the campus snapshot

```sh
npm run data:refresh
```

The refresh downloads from one of the configured Overpass endpoints, stages the cache, checks its checksum, normalizes the geometry, and validates the release before replacement. It requires network access. The checked-in files under `public/data/` let installs and builds use the current snapshot without Overpass. To regenerate from a valid local raw cache, run `python3 scripts/normalize.py` and `npm run validate:data`. Update individual evidence-backed names and offices in `data/campus-evidence.json`.

## Deploy

Run `npm run build` and serve the contents of `dist/` over HTTPS. This repository stays private; GitHub Pages serves only the built `dist/` site publicly. In repository **Settings → Pages**, select **GitHub Actions** as the source. Push to `main` to run checks and deploy, or manually run **Deploy campus map to GitHub Pages** from the Actions tab. The public URL is [sagardeepak671.github.io/IITD](https://sagardeepak671.github.io/IITD/). GitHub Pages availability for a private repository depends on the account plan. The Vite build uses relative asset paths for project subpaths.

## License

The application source code is available under the [MIT License](LICENSE). Campus data has separate terms: the derived OpenStreetMap dataset is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), with attribution and details in [public/data/NOTICE.txt](public/data/NOTICE.txt). Third-party dependencies and sources retain their own licenses.

### 3D surface detail

Zoom in to see facade bays, sunshades and roof-edge cornices. Street level adds a masonry surface pattern. Sports surfaces use the footprint orientation and the mapped sport tag for court or pitch markings. Trees in tagged parks and gardens illustrate planting density. Their positions, facade patterns and painted lines are procedural estimates. See the [Lecture Hall Complex detail view](docs/campus-detail.png).
