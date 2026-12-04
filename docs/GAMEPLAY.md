# Campus exploration

Select **Explore on foot** on the map. The first visit uses the selected map place or the Main Building and finds valid outdoor ground nearby. Returning from **Map** resumes the avatar. To start somewhere else, open **Pause**, choose an outdoor spawn, and select **Go to outdoor spawn**. A map destination selected between visits appears in the exploration HUD when reachable. Existing GPS controls continue to show the device's independent position.

| Action | Desktop | Touch |
| --- | --- | --- |
| Move | WASD, ZQSD if selected, or arrow keys | Left joystick |
| Jog, sprint | Hold J to jog or Shift to sprint | Jog toggle |
| Jump | Space | Jump |
| Look, camera distance | Drag to look, scroll to zoom, R to recenter | Drag the scene while moving |
| Interact | E or the contextual button | Contextual button |
| First or third person | V or camera button | Camera button |
| Pause, return to map | P or Pause, M or Esc for map | Pause and Map buttons |

The café, garden and Main Building sites have simulated benches and signs. Approach and face an eligible target to interact. Campus signs can start guidance to the Lecture Hall Complex. The original fictional students use mapped pedestrian routes and may briefly stop to talk. Café patrons and wildlife are simulation. The football spawn uses the mapped soccer pitch. Walk up to the ball, face the goal and kick. A goal records a score and the ball returns to its practice mark. The ball also resets if it leaves the practice area. Nearby building and place labels appear in Explore on foot. Select a place label to set walking guidance. Simulated students follow mapped public paths around the academic core, hostels and other campus hubs.

Pause settings cover avatar, movement keys, look sensitivity, invert Y, crowds, wildlife and sky motion. Time, weather and rendering quality use the map settings. The browser stores the last collision-valid fictional avatar position against the OSM snapshot version. It also stores exploration preferences. GPS coordinates, dialogue and activity scores are session-only.

## Geometry and asset provenance

- The original OSM geometry and pedestrian graph use the 2026-11-26T01:45:47Z snapshot. Coverage is 309 buildings, 43 land and water areas, 241 path records and 106 named places. Coordinates, notices, access tags and license remain in the public data manifest. [OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright)
- Outdoor movement uses the atlas coordinate system in meters, with X east, Z south and Y up. Continuous support comes from the terrain heightfield, with building, water, visible trunk, barrier and prop collision. Paths are used for directions and NPC navigation. See [the terrain source and accuracy report](GEOGRAPHIC_ACCURACY.md) for current grades and gaps.
- Gameplay assets are original procedural meshes and shader code authored for this repository. The local catalog is implemented by the rig in `src/game/avatar.ts`, furniture and activity geometry in `src/game/activities.ts`, and wildlife and sky in `src/game/nature.ts`. The application uses the existing Three.js MIT renderer. There are no external character models, branded clothing or runtime asset downloads.
- Furniture, signs, character appearances, wildlife, time-dependent activity, café offerings and practice equipment are simulated. The swimming pool uses OSM way 358768496 for its outline. The institutional prospectus supports the existence of campus swimming facilities. The current atlas shows the mapped footprint. Unknown pool basin and water levels remain open. [OSM pool outline](https://www.openstreetmap.org/way/358768496) · [IIT Delhi 2026–27 prospectus](https://home.iitd.ac.in/uploads/PROSPECTUS%202026-27.pdf)

## Evidence and remaining work

Run `npm run build` and start the production preview as in the README. Run `node scripts/capture-gameplay.mjs` to regenerate the Chrome screenshot sequence and frame timings at `artifacts/gameplay/`. The report includes the drawing buffer, GPU, sample length, frame percentiles and render counts. A separate browser run reached a student with normal controls and captured the dialogue in `artifacts/gameplay/conversation.jpg`. The gameplay tests use `?playDebug` for read-only simulation state and exercise the normal input handlers.

Next release work is longer validation of path-following, conversation and crowd behavior across times and weather, including repeated mode transitions under load. Camera movement near façade projections and seating alignment still benefit from manual inspection. Real-device touch, independent terrain and staircase grades, detailed pool deck and facilities, and full grounds furniture coverage remain open. Swimming, traffic, cycling, tours, journal, audio and photo tooling remain outside this implementation. The IIT Kanpur visual parity work remains open in the separate visual review.
