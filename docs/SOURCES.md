# Source index — checked 2026-11-26

Read only the sources needed for the current phase. Record actual retrieval dates, version/commit IDs where applicable, license and derived records in a provenance manifest. A working page does not imply permission to redistribute all its content.

## P0: reference and geography

| Source | URL | Use and limits |
|---|---|---|
| IITK 3D repository | https://github.com/nisarg3176/iitk-3d-map | Behavioral benchmark; README documents search, faculty offices, walking routes, GPS, preview, street-level, lighting, filtering, sharing, mobile. No explicit software license visible in root listing: inspect only, independently implement; don't bundle/copy code, JSON, preview assets. |
| IITK live demo | https://nisarg3176.github.io/iitk-3d-map/ | UX benchmark; inspect interactions and compare functionality, not pixel-perfect copying. |
| IITD DevClub | https://github.com/devclub-iitd/IITDAppWebsite | IITD-specific older 2D campus/map project; repo lists MIT. Inspect targeted map data and source history, confirm license for datasets/assets independently; keep original notice if reusing covered code. Its README references 13 hostels, not authoritative current coverage. |
| IITD DevClub site | http://campus.devclub.in | Deployment URL from repo README; availability not confirmed. |
| OSM campus boundary candidate | https://www.openstreetmap.org/way/283148869 | Candidate from Mapcarta listing https://mapcarta.com/W283148869; verify current tags, closed ring and actual extent. Not an official boundary. |
| OpenStreetMap copyright | https://www.openstreetmap.org/copyright | ODbL; persistent visible attribution plus accessible derivative database/notice as required. |
| Overpass docs | https://wiki.openstreetmap.org/wiki/Overpass_API | Extract building, path, land use and POI data in a bounded query; cache and respect rate limits. |
| Overpass query language | https://wiki.openstreetmap.org/wiki/OverpassQL | Way/node/relation extraction and geometry. |
| Official campus map landing | https://home.iitd.ac.in/for-faculty-around-campus-campus-map.php | Compare campus scope/labels; verify current map content, do not trace restricted imagery. |
| CSE-hosted campus map PDF | https://www.cse.iitd.ac.in/~shweta/iitdmap.pdf | Historical location reference, not current geometry or a licensed dataset. |
| Campus guide | https://home.iitd.ac.in/for-faculty-around-campus.php | General public campus orientation. |
| Infrastructure Unit | https://infra.iitd.ac.in/ | Public campus facilities and construction context; don't map utilities/security details. |

## P1: names, photos and enrichment

| Source | URL | Use |
|---|---|---|
| Official virtual tour | https://international.iitd.ac.in/campus-tour/ | Public visual reference for original models. Review photo terms; no texture copying unless permission is clear. |
| Lecture Hall Complex tour | https://international.iitd.ac.in/campus-tour/screen-2/ | Verify LHC appearance. |
| Hostel board | https://bhm.iitd.ac.in/ | Current hostel naming; cross-check dates and campus. |
| Official halls of residence | https://home.iitd.ac.in/hall-of-residence.php | Hostel reference. |
| Faculty directory entry | https://researchambit.iitd.ac.in/ | Find department profiles and published professional office locations. Do not guess missing rooms. |
| IITD library | https://library.iitd.ac.in/ | Library service details. |
| IITD Wiki | https://wiki.devclub.in/Main_Page | Secondary community context; verify against primary sources. |
| Wikimedia Main Building | https://commons.wikimedia.org/wiki/File:Indian_Institute_of_Technology_Delhi.jpg | Reference, check file's specific license and attribution before reuse. |
| Wikimedia Dogra Hall | https://commons.wikimedia.org/wiki/File:Dogra_Hall_and_Main_Building_of_IIT_Delhi.jpg | Reference, check file's license before reuse. |
| Wikimedia campus image | https://commons.wikimedia.org/wiki/File:Iit_Delhi_campus.jpg | Reference; photo geotag is camera position, not building centroid. |

## P2: implementation docs
- Three.js: https://threejs.org/docs/ ; examples: https://threejs.org/examples/
- Vite: https://vite.dev/guide/ ; static deployment: https://vite.dev/guide/static-deploy.html
- Geolocation: https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API
- Playwright: https://playwright.dev/docs/intro
- GeoJSON specification: https://www.rfc-editor.org/rfc/rfc7946
- GitHub Pages: https://docs.github.com/en/pages

## Acquisition priority
1. Validate OSM boundary, then fetch bounded geography with `scripts/fetch_osm.py` once. Cache raw data.
2. Inspect DevClub map-related files through a shallow clone only if necessary; don't install/run the unrelated project or access secret files. Verify data license, dates and coordinate matching.
3. Resolve names via official pages, hostel list, and public directories. Keep unsupported items as unresolved; no blind scraping of all faculty pages or private info. Respect robots/terms/rate limits.
4. Reference photos for priority landmarks. Record photo URL, author/license and evidence for each visual decision. Original procedural geometry preferred.
5. Optional user evidence: public-facing building photos or corrected entrances, with permission; never ask for these before making all feasible progress.
