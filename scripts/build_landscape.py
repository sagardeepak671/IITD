#!/usr/bin/env python3
"""Recover public landscape features from existing OSM geometry and an optional bounded refresh."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
from math import isfinite

from normalize import inside, source_id

POINTS = {'bench', 'waste_basket', 'bicycle_parking', 'fountain'}
BARRIERS = {'fence','wall','retaining_wall','hedge'}
TAGS = ('surface','width','height','step_count','incline','species','circumference','diameter_crown','material','bridge','tunnel','layer','access','foot')

def read(path):
    raw = path.read_bytes()
    data = json.loads(raw)
    if data.get('remark') or not data.get('elements') or not data.get('osm3s',{}).get('timestamp_osm_base'):
        raise ValueError(f'Incomplete OSM extract: {path}')
    return data, hashlib.sha256(raw).hexdigest()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--campus', type=Path, default=Path('public/data/campus.json'))
    parser.add_argument('--input', type=Path, default=Path('data/raw/osm.json'))
    parser.add_argument('--supplement', type=Path)
    parser.add_argument('--output', type=Path, default=Path('public/data/landscape.json'))
    args = parser.parse_args()
    campus = json.loads(args.campus.read_text())
    outline = campus['campusBoundary']
    rings = outline['coordinates'] if outline['type'] == 'MultiPolygon' else [outline['coordinates']]
    in_campus = lambda point: any(inside(point,p[0]) and not any(inside(point,h) for h in p[1:]) for p in rings)
    candidates = {}
    sources = []
    for file in filter(None,[args.input,args.supplement]):
        data, digest = read(file)
        stamp = data['osm3s']['timestamp_osm_base']
        sources.append({'snapshot':stamp,'sha256':digest,'cacheFile':file.name})
        for e in data['elements']:
            id = source_id(e)
            if id not in candidates or stamp >= candidates[id][1]:
                candidates[id] = (e,stamp)

    features = []
    for id,(e,stamp) in sorted(candidates.items()):
        if id == campus['boundaryId']: continue
        t = e.get('tags',{})
        if t.get('access') in ('private','no') or t.get('foot') in ('private','no'):
            continue
        kind = None
        if e['type'] == 'node':
            if t.get('natural') == 'tree': kind = 'tree'
            elif t.get('barrier') == 'bollard': kind = 'bollard'
            elif t.get('amenity') in POINTS: kind = t['amenity']
            elif t.get('highway') in ('street_lamp','crossing','bus_stop'): kind = t['highway']
            coords = [[e.get('lon'),e.get('lat')]]
        elif e['type'] == 'way':
            if t.get('barrier') in BARRIERS: kind = t['barrier']
            elif t.get('natural') == 'tree_row': kind = 'tree_row'
            elif t.get('highway') == 'steps': kind = 'steps'
            coords = [[p.get('lon'),p.get('lat')] for p in e.get('geometry',[])]
        else:
            continue
        if not kind or len(coords)<(1 if e['type']=='node' else 2):
            continue
        if not all(all(isinstance(x,(float,int)) and isfinite(x) for x in p) and in_campus(p) for p in coords):
            continue
        if kind in BARRIERS and (t.get('military') or t.get('boundary') or t.get('operator:type')=='military'):
            continue
        features.append({'id':id,'kind':kind,'coordinates':coords,'confidence':'mapped','source':'osm',
            'snapshot':stamp,'tags':{k:t[k] for k in TAGS if k in t}})
    obj = {'version':1,'boundaryId':campus['boundaryId'],'sources':sources,
           'license':'https://www.openstreetmap.org/copyright','features':features}
    temp=args.output.with_suffix('.tmp')
    temp.write_text(json.dumps(obj,separators=(',',':'))+'\n')
    temp.replace(args.output)
    print(json.dumps(dict(Counter(f['kind'] for f in features)),sort_keys=True))

if __name__=='__main__':
    main()
