#!/usr/bin/env python3
"""Build campus geometry from the checksummed Overpass cache using only stdlib."""
from collections import Counter, defaultdict
import csv
import hashlib
import json
from math import cos, hypot, isfinite, radians
from pathlib import Path
import re
if __package__:
    from .fetch_osm import atomic_write, validate
else:
    from fetch_osm import atomic_write, validate

ROOT = Path(__file__).resolve().parents[1]
METERS = 111195
WALKWAYS = {'footway', 'path', 'pedestrian', 'steps', 'living_street', 'residential',
            'service', 'tertiary', 'unclassified', 'secondary', 'primary', 'cycleway'}
BLOCKED = {'no', 'private', 'customers', 'delivery', 'agricultural', 'forestry', 'use_sidepath'}
FOOT_YES = {'yes', 'designated', 'permissive', 'official'}
OSM = ['osm']


def point(item):
    p = (item['lon'], item['lat'])
    if not all(isfinite(x) for x in p) or not (-180 <= p[0] <= 180 and -90 <= p[1] <= 90):
        raise ValueError('Invalid geographic coordinates')
    return p


def source_id(e):
    return f"{e['type']}/{e['id']}"


def distance(a, b):
    return METERS * hypot((a[0] - b[0]) * cos(radians((a[1]+b[1])/2)), a[1] - b[1])


def cross(a, b, c):
    return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])


def on_segment(p, a, b):
    return abs(cross(a, b, p)) < 1e-13 and all(
        min(a[i], b[i])-1e-10 <= p[i] <= max(a[i], b[i])+1e-10 for i in (0, 1))


def intersects(a, b, c, d):
    if any(on_segment(p, x, y) for p, x, y in ((a,c,d),(b,c,d),(c,a,b),(d,a,b))):
        return True
    return (cross(a,b,c) > 0) != (cross(a,b,d) > 0) and (cross(c,d,a) > 0) != (cross(c,d,b) > 0)


def valid_ring(ring):
    if len(ring) < 4 or ring[0] != ring[-1] or len(set(ring[:-1])) != len(ring)-1:
        return False
    a = ring[0]
    if abs(sum(cross(a, x, y) for x, y in zip(ring, ring[1:]))) < 1e-14:
        return False
    edges = list(zip(ring, ring[1:]))
    return not any(intersects(*ab, *cd)
                   for i, ab in enumerate(edges) for j, cd in enumerate(edges[i+2:], i+2)
                   if (i,j) != (0,len(edges)-1))


def inside(p, ring, inclusive=True):
    x, y = p
    result = False
    for a, b in zip(ring, ring[1:]):
        if inclusive and on_segment(p, a, b):
            return True
        if (a[1] > y) != (b[1] > y) and x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]:
            result = not result
    return result


def in_polygon(p, polygon):
    return inside(p, polygon[0]) and not any(inside(p, hole) for hole in polygon[1:])


def center_polygon(polygons):
    ring = max((p[0] for p in polygons), key=lambda r: abs(sum(cross(r[0], a, b) for a, b in zip(r,r[1:]))))
    center = tuple(sum(p[i] for p in ring[:-1])/(len(ring)-1) for i in (0,1))
    if any(in_polygon(center, p) for p in polygons):
        return center
    ys = [p[1] for p in ring]
    best = None
    for i in range(1, 12):
        y = min(ys)+(max(ys)-min(ys))*i/12
        xs = sorted((b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]
                    for poly in polygons for r in poly for a,b in zip(r,r[1:])
                    if (a[1]>y) != (b[1]>y))
        for left, right in zip(xs,xs[1:]):
            test = ((left+right)/2, y)
            if (not best or right-left>best[0]) and any(in_polygon(test,p) for p in polygons):
                best = (right-left, test)
    return best[1] if best else ring[0]


def stitch(lines):
    output = []
    while lines:
        ring = lines.pop(0)
        while ring[0] != ring[-1]:
            tail = ring[-1]
            match = next((i for i, line in enumerate(lines) if tail in (line[0], line[-1])), None)
            if match is None:
                return None
            line = lines.pop(match)
            ring += (line if line[0] == tail else line[::-1])[1:]
        if not valid_ring(ring):
            return None
        output.append(ring)
    return output


def polygons(element):
    if element['type'] == 'way':
        ring = [point(p) for p in element.get('geometry', []) if p]
        return [[ring]] if valid_ring(ring) else None
    if element['type'] != 'relation' or element.get('tags', {}).get('type') != 'multipolygon':
        return None
    groups = defaultdict(list)
    for member in element['members']:
        if member.get('role') not in ('outer', 'inner', '') or member['type'] != 'way':
            continue
        line = [point(p) for p in member.get('geometry', []) if p]
        if len(line) < 2:
            return None
        groups[member['role'] or 'outer'].append(line)
    outer, inner = stitch(groups['outer']), stitch(groups['inner'])
    if not outer or inner is None:
        return None
    result = [[ring] for ring in outer]
    for hole in inner:
        host = next((p for p in result if all(inside(x, p[0], False) for x in hole) and
                     not any(intersects(a,b,c,d) for a,b in zip(hole,hole[1:])
                             for c,d in zip(p[0],p[0][1:]))), None)
        if host is None or any(inside(hole[0], h) or inside(h[0], hole) or
                               any(intersects(a,b,c,d) for a,b in zip(hole,hole[1:])
                                   for c,d in zip(h,h[1:])) for h in host[1:]):
            return None
        host.append(hole)
    return result


def geo(polys):
    return {'type': 'Polygon', 'coordinates': polys[0]} if len(polys) == 1 else {
        'type': 'MultiPolygon', 'coordinates': polys}


def category(tags, name):
    building, amenity, leisure = (tags.get(k, '') for k in ('building','amenity','leisure'))
    lower = name.lower()
    if tags.get('barrier') in {'gate','lift_gate','swing_gate'} and name:
        return 'gate'
    if building in {'hostel','dormitory'} or 'hostel' in lower or tags.get('tourism') == 'hostel':
        return 'hostel'
    if amenity in {'hospital','clinic','pharmacy','doctors'} or building == 'hospital':
        return 'health'
    if amenity in {'restaurant','fast_food','cafe','food_court','ice_cream'} or tags.get('shop') in {'tea','bakery'}:
        return 'food'
    if amenity in {'atm','bank','toilets','drinking_water','post_office','marketplace'} or tags.get('shop'):
        return 'service'
    if leisure in {'pitch','sports_centre','track','swimming_pool','fitness_centre','playground'}:
        return 'sports'
    if leisure in {'park','garden'} or tags.get('natural') == 'wood':
        return 'greenery'
    if amenity in {'conference_centre','theatre','arts_centre'}:
        return 'student'
    if building in {'university','college','school'} or amenity in {'library','college','university'} or 'department' in lower:
        return 'academic'
    return 'other'


def public_amenity(tags, name):
    amenity = tags.get('amenity')
    if amenity == 'toilets':
        return 'toilet' if tags.get('access') in FOOT_YES else None
    if amenity in {'drinking_water', 'atm', 'pharmacy', 'restaurant', 'fast_food', 'cafe'}:
        return amenity
    if tags.get('shop') == 'copyshop' or 'photocopy' in name.lower():
        return 'photocopy'
    if tags.get('shop') == 'repair' and 'cycle' in name.lower():
        return 'cycle_repair'
    return 'laundry' if tags.get('shop') == 'laundry' else None


def height(tags, kind):
    value = re.fullmatch(r'(\d+(?:\.\d+)?)\s*(m|ft|feet)?', tags.get('height','').strip())
    if value:
        meters = float(value[1])*(.3048 if value[2] in ('ft','feet') else 1)
        if .5 <= meters <= 150:
            return round(meters, 2), 'source_verified', 'OSM height'
    levels = tags.get('building:levels','')
    if re.fullmatch(r'\d+(?:\.\d+)?', levels) and 0 < float(levels) <= 40:
        return round(float(levels)*3.3, 2), 'estimated', 'OSM levels × 3.3 m'
    return {'academic':12,'hostel':13,'health':9,'food':4,'service':4,'student':9}.get(kind,7), 'estimated', 'Category estimate'


def permitted(tags):
    foot = tags.get('foot','')
    return (foot not in BLOCKED and (foot in FOOT_YES or tags.get('access') not in BLOCKED)
            and all(tags.get(key) in (None, '', '24/7') for key in ('foot:conditional','access:conditional')))


def build(raw_dir=ROOT / 'data/raw', output_dir=ROOT / 'public/data'):
    config = json.loads((ROOT/'data/campus-config.json').read_text())
    evidence = json.loads((ROOT/'data/campus-evidence.json').read_text())
    raw = (raw_dir/'osm.json').read_bytes()
    meta = json.loads((raw_dir/'osm.meta.json').read_text())
    snapshot = json.loads(raw)
    validate(snapshot)
    if hashlib.sha256(raw).hexdigest() != meta['sha256'] or not meta['osmTimestamp']:
        raise ValueError('Snapshot provenance mismatch')
    items = {source_id(e):e for e in snapshot['elements']}
    candidate = config['candidateBoundary']
    boundary_id = f"{candidate['type']}/{candidate['id']}"
    boundary = items[boundary_id]
    campus = polygons(boundary)
    if (not candidate['verified'] or not campus or len(campus) != 1 or
            boundary.get('tags', {}).get('name') != config['boundaryReview']['name'] or
            boundary['tags'].get('amenity') != 'university'):
        raise ValueError('Campus boundary needs a fresh review')
    ring = campus[0][0]
    if not all(config['discoveryBbox'][1] <= p[0] <= config['discoveryBbox'][3] and
               config['discoveryBbox'][0] <= p[1] <= config['discoveryBbox'][2] for p in ring):
        raise ValueError('Reviewed boundary extends outside the extract')
    buildings, areas, trees, places, paths, barriers = [], [], [], [], [], []
    entrances, parts, polygons_by_id = {}, [], {}
    stats = Counter()
    inside_cache = {}

    def scoped(p):
        if p not in inside_cache:
            inside_cache[p] = in_polygon(p, campus[0])
        return inside_cache[p]

    represented = set()
    for id, e in items.items():
        tags = e.get('tags', {})
        if e['type'] != 'relation' or 'building' not in tags:
            continue
        shape = polygons(e)
        if shape and scoped(center_polygon(shape)):
            represented.update(f"way/{m['ref']}" for m in e['members'] if m.get('role') in ('outer','inner',''))
            polygons_by_id[id] = shape

    for id, e in sorted(items.items()):
        if id == boundary_id:
            continue
        t = e.get('tags', {})
        name = t.get('name','')
        extra = evidence['places'].get(id, {})
        name = extra.get('name',name)
        kind = extra.get('category',category(t,name))
        is_building = t.get('building') not in (None, 'no', 'storage_tank', 'technical', 'service') and id not in represented
        is_part = t.get('building:part') not in (None, 'no')
        area_kind = ('water' if t.get('natural') == 'water' or 'water' in t or t.get('leisure') == 'swimming_pool' else 'woods'
                     if t.get('natural') == 'wood' else 'sports' if kind == 'sports' else 'green'
                     if kind == 'greenery' or t.get('landuse') in {'grass','recreation_ground','forest'} else None)
        shape = None
        if e['type'] == 'node':
            center = point(e)
            if not scoped(center):
                continue
            if t.get('natural') == 'tree':
                trees.append({'id':id,'point':center,'sourceIds':OSM})
            if t.get('entrance') in {'main','yes'} and permitted(t):
                entrances[id] = center
            if t.get('barrier') and (not permitted(t) or t.get('locked') == 'yes'):
                barriers.append(str(e['id']))
        else:
            line = [point(p) for p in e.get('geometry',[]) if p]
            road = t.get('highway')
            if e['type'] == 'way' and road in WALKWAYS | {'trunk','trunk_link','primary_link','secondary_link','tertiary_link'} and len(line) > 1 and len(line) == len(e.get('nodes',[])):
                for index in range(len(line)-1):
                    a,b = line[index:index+2]
                    midpoint = tuple((x+y)/2 for x,y in zip(a,b))
                    if not (scoped(midpoint) or scoped(a) or scoped(b)) or distance(a,b) < .01:
                        continue
                    if not (scoped(midpoint) or distance(a,b) < 85):
                        continue
                    if paths and paths[-1]['osmId'] == id and paths[-1]['lastIndex'] == index-1:
                        paths[-1]['points'].append(b)
                        paths[-1]['nodes'].append(str(e['nodes'][index+1]))
                        paths[-1]['lastIndex'] = index
                        continue
                    eligible = (permitted(t) and t.get('area') != 'yes' and t.get('indoor') != 'yes' and
                                t.get('service') != 'driveway' and
                                (road in WALKWAYS - {'cycleway','primary','secondary'} or
                                 t.get('foot') in FOOT_YES))
                    paths.append({'id':f'{id}:{index}','osmId':id,'lastIndex':index,
                                  'points':[a,b],'nodes':list(map(str,e['nodes'][index:index+2])),
                                  'highway':road,'name':t.get('name'),'access':t.get('access'),
                                  'foot':t.get('foot'),'surface':t.get('surface'),
                                  'steps':road=='steps','bridge':t.get('bridge'),'tunnel':t.get('tunnel'),
                                  'layer':t.get('layer','0'),'walkable':eligible,
                                  'direction':{'yes':1,'1':1,'-1':-1,'reverse':-1}.get(t.get('oneway:foot'),0),
                                  'sourceIds':OSM})
            if not (is_building or is_part or area_kind or name):
                continue
            if e['type'] == 'way' and line and not any(scoped(p) for p in line):
                continue
            shape = polygons_by_id.get(id) or polygons(e)
            if not shape:
                if (is_building or is_part or area_kind) and (len(line) > 2 or e['type'] == 'relation'):
                    stats['invalidOrOpenGeometry'] += 1
                if extra and line and not is_building and not area_kind:
                    center = line[len(line)//2]
                else:
                    continue
            else:
                center = center_polygon(shape)
            if not scoped(center):
                continue
        private_building = (bool(t.get('addr:unit')) or
                            bool(re.fullmatch(r'[\dA-Z]+/[\dA-Z]+',name)) or
                            'residence' in name.lower() or 'apartment' in name.lower() or
                            t.get('building') in {'house','apartments'})
        if is_building and shape:
            meters, status, rule = height(t,kind)
            record = {'id':id,'geometry':geo(shape),'heightM':meters,'heightStatus':status,
                      'heightEvidence':rule,'category':kind,'sourceIds':OSM,
                      'name':name if name and not private_building else None,
                      'appearance':extra.get('appearance'),'appearanceStatus':'estimated',
                      'appearanceSourceIds':extra.get('appearanceEvidence',[]),
                      'members':[f"way/{m['ref']}" for m in e.get('members',[]) if m['type']=='way']}
            (parts if is_part else buildings).append(record)
        elif is_part and shape:
            meters, status, rule = height(t,kind)
            parts.append({'id':id,'geometry':geo(shape),'heightM':meters,'heightStatus':status,
                          'heightEvidence':rule,'category':kind,'sourceIds':OSM,'name':None,'members':[]})
        if area_kind and shape and not is_building:
            areas.append({'id':id,'geometry':geo(shape),'kind':area_kind,'sport':t.get('sport'),'leisure':t.get('leisure'),'sourceIds':OSM})
        generic = {'toilets':'Public toilet','drinking_water':'Drinking water','atm':'ATM',
                   'pharmacy':'Pharmacy','hospital':'Hospital','fast_food':None}
        if not name and permitted(t) and (t.get('amenity')!='toilets' or t.get('access') in FOOT_YES):
            name = generic.get(t.get('amenity'),'')
        excluded = (id in evidence['excludePlaces'] or private_building or id in represented or
                    t.get('amenity') in {'parking','bicycle_parking','motorcycle_parking'})
        mapped_gate = kind == 'gate' and t.get('access') == 'permissive'
        if name and not excluded and (permitted(t) or mapped_gate) and (extra or (not t.get('highway') and (kind != 'other' or (is_building and not t.get('shop'))))):
            ids = OSM + extra.get('evidence',[])
            places.append({'id':id,'name':name,'category':kind,'point':center,'aliases':extra.get('aliases',[]),
                           'buildingId':id if is_building and shape and not is_part else None,'entranceId':None,
                           'description':extra.get('description'),'featured':extra.get('featured',False),
                           'restricted':mapped_gate and (not permitted(t) or t.get('locked') == 'yes'),
                           'amenity':public_amenity(t, name), 'featuredOrder':extra.get('featuredOrder'),
                           'sourceIds':ids,'status':'source_verified',
                           'fieldSources':{'name':ids,'point':OSM,'category':ids},
                           'fieldConfidence':{'name':'source_verified','point':'source_verified','entrance':'unknown'}})

    for part in parts:
        geometry = part['geometry']
        pp = [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']
        parent = next((b for b in buildings if b['id'] != part['id'] and all(
            any(in_polygon(p, poly) for poly in ([b['geometry']['coordinates']] if b['geometry']['type']=='Polygon'
                else b['geometry']['coordinates'])) for shell in pp for p in shell[0])), None)
        if parent:
            stats['overlappingPartsOmitted'] += 1
        else:
            buildings.append(part)
    public_nodes = {n for p in paths if p['walkable'] for n in p['nodes']} - set(barriers)
    matches = {}
    for place in places:
        if not place['buildingId']:
            continue
        building = next(b for b in buildings if b['id'] == place['buildingId'])
        shape = building['geometry']
        outer = [shape['coordinates'][0]] if shape['type']=='Polygon' else [p[0] for p in shape['coordinates']]
        found = [(id,p) for id,p in entrances.items() if id.split('/')[1] in public_nodes and
                 any(any(on_segment(p,a,b) for a,b in zip(r,r[1:])) for r in outer)]
        if found:
            id,p = min(found,key=lambda pair: distance(pair[1],place['point']))
            place['entranceId'] = id
            place['fieldSources']['entrance'] = OSM
            place['fieldConfidence']['entrance'] = 'source_verified'
            matches[id] = p

    lookup = {p['id']:p for p in places}
    people = []
    for person in evidence['people']:
        if person['placeId'] in lookup:
            source = person['source']
            people.append({**{k:v for k,v in person.items() if k!='source'},
                           'sourceIds':[source],'directoryUrl':evidence['sources'][source]})
    missing = sorted(set(evidence['places']) - set(lookup))
    if missing:
        raise ValueError(f'Sourced place review needed; IDs absent: {missing}')
    sources = [{'id':'osm','url':'https://www.openstreetmap.org/copyright','type':'map database',
                'license':'ODbL 1.0','licenseUrl':'https://opendatacommons.org/licenses/odbl/1-0/',
                'accessedAt':meta['retrievedAt'],'dataTimestamp':meta['osmTimestamp'],
                'endpoint':meta['endpoint'],'sha256':meta['sha256'],
                'boundaryUrl':f'https://www.openstreetmap.org/{boundary_id}'}]
    sources += [{'id':id,'url':url,'type':'visual reference' if id.startswith('commons') else 'institutional reference',
                 'license':'CC0 1.0' if id.startswith('commons') else 'public facts only',
                 'accessedAt':config['boundaryReview']['checkedAt']} for id,url in evidence['sources'].items()]
    dataset = {'schemaVersion':1,'kind':'release','generatedAt':meta['retrievedAt'],
               'osmTimestamp':meta['osmTimestamp'],'sourceIds':[s['id'] for s in sources],
               'origin':(config['origin']['lon'],config['origin']['lat']),
               'campusBoundary':geo(campus),'boundaryId':boundary_id,'boundaryReview':config['boundaryReview'],
               'buildings':buildings,'areas':areas,'trees':trees,'places':places,
               'paths':[{k:v for k,v in p.items() if k!='lastIndex'} for p in paths],
               'blockedNodes':barriers,'entrances':[{'id':id,'point':p,'sourceIds':OSM} for id,p in sorted(matches.items())],
               'people':people}
    coverage = summarize(dataset, stats)
    for name, value in [('campus',dataset),('sources',sources),('coverage',coverage)]:
        atomic_write(output_dir/f'{name}.json', (json.dumps(value,ensure_ascii=False,separators=(',',':'))+'\n').encode())
    print(json.dumps({k:v for k,v in coverage.items() if k not in ('landmarks','hostelNames')},ensure_ascii=False,indent=2))


def summarize(data, stats):
    graph = defaultdict(set)
    length, walk_length = 0, 0
    for path in data['paths']:
        for a,b,n,m in zip(path['points'],path['points'][1:],path['nodes'],path['nodes'][1:]):
            d = distance(a,b)
            length += d
            if path['walkable'] and n not in data['blockedNodes'] and m not in data['blockedNodes']:
                walk_length += d
                graph[n].add(m)
                graph[m].add(n)
    remaining = set(graph)
    sizes = []
    while remaining:
        stack = [remaining.pop()]
        count = 0
        while stack:
            next_node = stack.pop()
            count += 1
            neighbors = graph[next_node] & remaining
            remaining.difference_update(neighbors)
            stack.extend(neighbors)
        sizes.append(count)
    mapping = {
        'Main Building':['way/44408525'],'Lecture Hall Complex':['relation/19120455'],
        'Central Library':['way/272259457'],'Dogra Hall':['way/1097568674'],
        'Bharti Building':['way/272261119'],'School of Information Technology':['way/649533941'],
        'Main Gate':['node/301037272'],'Student Activity Centre':['way/351840871'],
        'Research and Innovation Park':['way/1088202869'], 'Open Air Theatre':['way/1385723579'],
        'Hospital':['way/272259459'], 'Swimming pool':['way/358768496'],
    }
    places = data['places']
    lookup = {p['id']:p for p in places}
    landmarks = []
    with (ROOT/'data/landmark-checklist.csv').open() as sheet:
        for row in csv.DictReader(sheet):
            matches = [lookup[id] for id in mapping.get(row['name'],[]) if id in lookup]
            if not matches and row['name'] in ('Hospital','Swimming pool','Hostels','Sports grounds','Canteens',
                                                'Photocopy shops','Cycle repair','ATMs','Public toilets and drinking water'):
                predicates = {
                    'Hospital':lambda p:p['category']=='health' and 'hospital' in p['name'].lower(),
                    'Swimming pool':lambda p:p['category']=='sports' and 'pool' in p['name'].lower(),
                    'Hostels':lambda p:p['category']=='hostel',
                    'Sports grounds':lambda p:p['category']=='sports',
                    'Canteens':lambda p:p['category']=='food',
                    'Photocopy shops':lambda p:'photocopy' in p['name'].lower(),
                    'Cycle repair':lambda p:'cycle repair' in p['name'].lower(),
                    'ATMs':lambda p:'atm' in p['name'].lower(),
                    'Public toilets and drinking water':lambda p:p['category']=='service' and
                    any(word in p['name'].lower() for word in ('toilet','drinking','water cooler')),
                }
                matches = list(filter(predicates[row['name']],places))
            landmarks.append({'name':row['name'],'status':'mapped' if matches else 'unresolved',
                              'ids':[p['id'] for p in matches]})
    return {'osmTimestamp':data['osmTimestamp'],'buildings':len(data['buildings']),
            'paths':len(data['paths']),'pathKm':round(length/1000,2),'routableKm':round(walk_length/1000,2),
            'weakComponents':len(sizes),'largestComponentNodes':max(sizes,default=0),
            'heights':dict(Counter(b['heightStatus'] for b in data['buildings'])),
            'heightMethods':dict(Counter(b['heightEvidence'] for b in data['buildings'])),
            'namedPlaces':len(places),'categories':dict(Counter(p['category'] for p in places)),
            'amenities':dict(Counter(p['amenity'] for p in places if p['amenity'])),
            'trees':len(data['trees']),'areas':len(data['areas']),'publicGraphEntrances':len(data['entrances']),
            'landmarkChecklistMapped':sum(x['status']=='mapped' for x in landmarks),
            'landmarkChecklistTotal':len(landmarks),'landmarks':landmarks,
            'hostelNames':sorted(p['name'] for p in places if p['category']=='hostel'),
            'unresolvedHostelNames':['Sahyadri','Vikramshila/Taxila hostel status'],
            'peopleWithRoom':sum(bool(p['publishedOfficeRoom']) for p in data['people']),
            'peopleWithoutRoom':sum(not p['publishedOfficeRoom'] for p in data['people']),
            'geometryNotes':dict(stats)}


if __name__ == '__main__':
    build()
