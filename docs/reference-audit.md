# Renderer source audit

IIT Kanpur revision [a42d9865c09fc7546d87eda4dd3aeb521c7cf008](https://github.com/nisarg3176/iitk-3d-map/tree/a42d9865c09fc7546d87eda4dd3aeb521c7cf008) was inspected from pinned local downloads. GitHub's license API returned 404. No reuse permission was identified. The Delhi implementation uses independent code, campus geometry and generated assets. The working directory has no Git metadata, so the pre-change record is the prior verified checkpoint and archived captures.

| Subsystem | Reference anchor in index.html | Active Delhi path and decision | Check |
| --- | --- | --- | --- |
| Renderer and camera | WebGL initialization, perspective camera, HOME_T, HOME_OFF | SpatialSurface stays active. Retain native MSAA/High DPR and a perspective orbit with orthographic top-down. Use neutral tone mapping on the WebGL output | High 2× drawing buffer, mode switching |
| Framing and interactions | flyTo, set2D, setAngleLock, updateLabels | CampusView projection, collision-filtered HTML labels and existing camera controls stay active | Overview, route, 2D, walk and touch captures |
| Building details | Building override dispatch, hipRoof, bespoke structural builders | SpatialSurface triangulates and picks footprints. Architecture profiles direct Detail batches. Selective roof geometry replaces generic roof equipment | Academic, hostel and residential views |
| Windows | windowTextures, wall UV mapping, applyLights | FacadeBatches replaces per-window cubes with matched color and emission atlases on metric facade bays. Structural bands remain geometry | Day/night close-ups |
| Terrain and road ribbons | land-use shapes, road batches, AO canvas | Retain projected road and area meshes. Add campus-footprint contact mask around buildings and trees | Full fit and close-up |
| Trees and light | Instanced trees, AO mask, lamp pools | Retain Delhi exclusion checks, instanced variants and ground lamp pools. Add low-cost contact shading | Street, day, night, overhead |
| Navigation and data | wayAt, directions, faculty catalog | Keep existing Delhi graph, WGS84 projection, POIs and app integration | Unit and production browser tests |

The pinned `campus.json` includes building, road, area, label, point, place, lamp, tree, utility and detail collections. `people.json` has source, fetch metadata and items. Delhi continues to use its own validated data model. Cached benchmark screenshots record prior live day, night, overhead and walk inspection.
