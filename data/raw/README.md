# OpenStreetMap acquisition cache

Run `python3 scripts/fetch_osm.py` to acquire or check the bounded snapshot, or `npm run data:refresh` to stage and validate a full update. The local `osm.json` and `osm.meta.json` are ignored by Git. The metadata includes the endpoint, exact query, source timestamp and SHA-256 checksum.

Production builds use the validated derivative files under `public/data/`. The raw data and the OSM-derived public map retain OpenStreetMap attribution and ODbL 1.0 licensing. See `public/data/NOTICE.txt`.
