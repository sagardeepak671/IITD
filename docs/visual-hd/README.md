# HD scene comparison

All current desktop captures use a 1440 × 900 CSS viewport and a 2880 × 1800 drawing buffer in High mode. The baseline captures show the same campus or place from the previous renderer. The perspective orbit lens changes the composition of the 3D views.

| View | Before | Current |
| --- | --- | --- |
| Academic district | [Opening view](before-opening.png) | [Academic district](02-academic.jpg) |
| Lecture Hall Complex | [LHC](before-lhc.png) | [LHC](03-lecture-hall.jpg) |
| Full-campus 2D | [Canvas map](before-2d.png) | [Shared top-down scene](09-top-down.jpg) |

[Wide daytime](01-day-overview.jpg) · [Main Building](04-main-building.jpg) · [Hostels](05-hostel.jpg) · [Sports grounds](06-sports.jpg) · [Wide night](07-night-overview.jpg) · [Night detail](08-night-detail.jpg) · [Close-up 2D](10-top-down-detail.jpg) · [Street level](11-street.jpg) · [Bharti](12-bharti.jpg) · [Library](13-library.jpg)

## Reproduce

Start `npm run dev` and run `node scripts/capture-visual-hd.mjs` with desktop Chrome installed. For a production preview, pass its full base URL via `CAMPUS_CAPTURE_URL`. The script records drawing-buffer dimensions, antialiasing samples, and zoom frame intervals in addition to capturing the views.

## Reference and remaining gaps

The IIT Kanpur comparison shows a denser network of individually modelled façades, entrances, sports-side infrastructure and path furniture. The current IIT Delhi scene uses original geometry and textures, with shared world-space map materials and landmark-specific configurations. Bharti’s galleries and recessed rows reflect the placement brochure photograph. Roof-section dimensions, balcony depths, planting and light placement are approximations. Further views and measurements for Academic Complex East/West, individual hostels and entrances are needed for comparable architectural specificity. [IIT Kanpur live map](https://nisarg3176.github.io/iitk-3d-map/) · [Bharti School brochure](https://bhartischool.iitd.ac.in/assets/documents/placements/placement-brochure-2025-26.pdf)
