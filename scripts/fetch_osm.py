#!/usr/bin/env python3
"""Fetch and cache a bounded OSM snapshot. Python 3 stdlib only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
from datetime import datetime, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
ENDPOINTS = ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter")


def make_query(config):
    s, w, n, e = map(float, config['discoveryBbox'])
    if not (-90 <= s < n <= 90 and -180 <= w < e <= 180 and n-s < .1 and e-w < .1):
        raise ValueError('Invalid or excessive bbox')
    bbox = f'{s},{w},{n},{e}'
    boundary = config['candidateBoundary']
    typ = boundary['type']
    if typ not in ('way', 'relation') or int(boundary['id']) <= 0:
        raise ValueError('Invalid candidate boundary')
    filters = ['["building"]', '["building:part"]', '["highway"]', '["landuse"]', '["leisure"]', '["natural"]', '["waterway"]', '["water"]', '["amenity"]', '["shop"]', '["entrance"]', '["barrier"]', '["tourism"]', '["office"]', '["man_made"="tower"]']
    parts = [f'  nwr{f}({bbox});' for f in filters]
    return '[out:json][timeout:90];\n(\n' + f'  {typ}({int(boundary["id"])});\n' + '\n'.join(parts) + '\n);\nout body geom;\n'


def validate(data):
    if not isinstance(data, dict) or data.get('remark') or not isinstance(data.get('elements'), list) or not data['elements']:
        raise ValueError('Empty, incomplete or invalid Overpass response')
    counts = {}
    for elem in data['elements']:
        typ = elem.get('type')
        if typ not in ('node','way','relation') or not isinstance(elem.get('id'), int):
            raise ValueError('Invalid OSM element')
        counts[typ] = counts.get(typ, 0) + 1
    if not counts.get('way'):
        raise ValueError('No ways in snapshot')
    if not any('building' in el.get('tags', {}) for el in data['elements']):
        raise ValueError('No buildings in snapshot')
    return counts


def atomic_write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(content)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--config', type=Path, default=ROOT/'data/campus-config.json')
    p.add_argument('--out', type=Path, default=ROOT/'data/raw/osm.json')
    p.add_argument('--refresh', action='store_true', help='explicitly re-download instead of using valid cache')
    p.add_argument('--endpoint', action='append', help='override endpoint(s)')
    args = p.parse_args()
    config = json.loads(args.config.read_text())
    query = make_query(config)
    meta_path = args.out.with_suffix('.meta.json')
    if args.out.exists() and not args.refresh:
        try:
            raw = args.out.read_bytes()
            counts = validate(json.loads(raw))
            meta = json.loads(meta_path.read_text())
            if meta['sha256'] != hashlib.sha256(raw).hexdigest() or meta['query'] != query:
                raise ValueError('Cached data/query mismatch')
            print('Using cached snapshot:', counts, meta['retrievedAt'])
            return 0
        except (OSError, ValueError, KeyError) as e:
            print('Cache unusable:', e)
    for endpoint in args.endpoint or ENDPOINTS:
        try:
            request = Request(endpoint, data=urlencode({'data': query}).encode(), headers={'User-Agent':'IITD3DStudentProject/0.1 (one-time public map extraction)', 'Accept':'application/json'})
            with urlopen(request, timeout=120) as r:
                raw = r.read(100_000_001)
            if len(raw) > 100_000_000:
                raise ValueError('Response exceeds 100 MB cap')
            data = json.loads(raw)
            counts = validate(data)
            meta = {'retrievedAt':datetime.now(timezone.utc).isoformat(), 'endpoint':endpoint, 'query':query, 'osmTimestamp':data.get('osm3s', {}).get('timestamp_osm_base'), 'sha256':hashlib.sha256(raw).hexdigest(), 'counts':counts, 'license':'ODbL 1.0', 'attribution':'© OpenStreetMap contributors', 'licenseUrl':'https://www.openstreetmap.org/copyright', 'boundaryVerified':False}
            atomic_write(args.out, raw)
            atomic_write(meta_path, json.dumps(meta, indent=2).encode())
            print('Saved real-source snapshot:', counts, args.out)
            print('Next: verify boundary and normalize; this is not release-ready data.')
            return 0
        except (OSError, ValueError) as e:
            print(f'{endpoint}: {type(e).__name__}: {e}')
    print('Fetch failed; retain previous snapshot if present. Do not use fixture data in release.')
    return 1

if __name__ == '__main__':
    raise SystemExit(main())
