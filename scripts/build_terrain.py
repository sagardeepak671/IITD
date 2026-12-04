#!/usr/bin/env python3
"""Convert cached, licensed elevation samples into a local metric heightfield."""
import argparse
import csv
import hashlib
import json
from math import cos, radians, floor, ceil
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import from_bounds
from acquire_gedtm import FILES

URL = 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N28_00_E077_00_DEM/Copernicus_DSM_COG_10_N28_00_E077_00_DEM.tif'
LICENSE = 'https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf'
NOTICE = 'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved'
METERS = 6371008.8 * np.pi / 180
STEP = 8
BUFFER = 176
H0 = 233.8
GEDTM_CITATION = 'Ho, Y.-F., and Hengl, T. (2026). GEDTM30 v1.2.0, OpenGeoHub. DOI: 10.5281/zenodo.18887460. Adapted by clipping and resampling to the IIT Delhi campus grid.'


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n')
    temp.replace(path)

def inside(x, z, ring, local):
    result = np.zeros(np.broadcast_shapes(np.shape(x), np.shape(z)), dtype=bool)
    for a, b in zip(ring, ring[1:]):
        ax, az = local(a)
        bx, bz = local(b)
        if az != bz:
            result ^= ((az > z) != (bz > z)) & (x < ax + (bx-ax)*(z-az)/(bz-az))
    return result

def geometry_mask(x, z, geometry, local):
    out = np.zeros(np.broadcast_shapes(np.shape(x), np.shape(z)), dtype=bool)
    for outer, *holes in (geometry['coordinates'] if geometry['type'] == 'MultiPolygon' else [geometry['coordinates']]):
        hit = inside(x, z, outer, local)
        for hole in holes:
            hit &= ~inside(x, z, hole, local)
        out |= hit
    return out

def limits(values):
    return [round(float(np.min(values)), 2), round(float(np.max(values)), 2)]

def sha(path):
    with path.open('rb') as source:
        return hashlib.sha256(source.read()).hexdigest()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--product', choices=('gedtm','copernicus'), default='gedtm')
    parser.add_argument('--input', type=Path)
    parser.add_argument('--source-url')
    parser.add_argument('--compare', type=Path, default=Path('data/raw/dem-delhi.tif'))
    parser.add_argument('--uncertainty', type=Path, default=Path('data/raw/gedtm-delhi-std.tif'))
    parser.add_argument('--report-folder', type=Path, default=Path('artifacts/accuracy'))
    parser.add_argument('--accessed', default='2026-11-27')
    parser.add_argument('--corrections', type=Path)
    parser.add_argument('--output', type=Path, default=Path('public/data/terrain.json'))
    args = parser.parse_args()
    gedtm = args.product == 'gedtm'
    file = args.input or Path('data/raw/gedtm-delhi.tif' if gedtm else 'data/raw/dem-delhi.tif')
    campus = json.loads(Path('public/data/campus.json').read_text())
    lon, lat = campus['origin']
    mx = METERS*cos(radians(lat))
    local = lambda point: ((point[0]-lon)*mx, (lat-point[1])*METERS)
    outline = campus['campusBoundary']
    rings = outline['coordinates'] if outline['type'] == 'MultiPolygon' else [outline['coordinates']]
    boundary = np.array([local(p) for outer, *_ in rings for p in outer])
    x0, z0 = (floor((v-BUFFER)/STEP)*STEP for v in boundary.min(axis=0))
    x1, z1 = (ceil((v+BUFFER)/STEP)*STEP for v in boundary.max(axis=0))
    bbox = [lon+x0/mx, lat-z1/METERS, lon+x1/mx, lat-z0/METERS]
    with rasterio.open(file) as raster:
        if raster.crs.to_epsg() != 4326 or raster.transform.b or raster.transform.d:
            raise ValueError('Expected a north-up EPSG:4326 GeoTIFF')
        dx, dz = raster.res[0]*mx, raster.res[1]*METERS
        if not (20 < dx < 45 and 20 < dz < 45):
            raise ValueError('Unexpected native resolution')
        padding = .0024
        west, south, east, north = bbox
        window = from_bounds(west-padding,south-padding,east+padding,north+padding,raster.transform).round_offsets().round_lengths()
        if window.col_off < 0 or window.row_off < 0 or window.col_off+window.width > raster.width or window.row_off+window.height > raster.height:
            raise ValueError('DEM does not cover requested neighborhood and interpolation margin')
        raw = raster.read(1,window=window,masked=True).astype('float64').filled(np.nan)
        grid = raster.window_transform(window)
        native = list(raster.res)
        nodata = raster.nodata
    sx = (grid.c + (np.arange(raw.shape[1])+.5)*grid.a-lon)*mx
    sz = (lat-grid.f - (np.arange(raw.shape[0])+.5)*grid.e)*METERS
    XX, ZZ = np.meshgrid(sx,sz)
    native_campus = geometry_mask(XX,ZZ,outline,local)
    excluded = ~np.isfinite(raw)
    for feature in ([] if gedtm else [*campus['buildings'],*(a for a in campus['areas'] if a['kind'] in ('woods','water'))]):
        excluded |= geometry_mask(XX,ZZ,feature['geometry'],local)
    # A masked DSM sample falls back to nearby valid samples, bounded at ~125 m.
    # Median with a small deadband removes isolated above-ground spikes without flattening the broad contour.
    filtered = raw.copy()
    for i in range(raw.shape[0]):
        for j in range(raw.shape[1]):
            r0,r1,c0,c1 = max(0,i-4),i+5,max(0,j-4),j+5
            values = raw[r0:r1,c0:c1]
            gap = np.hypot(XX[r0:r1,c0:c1]-sx[j],ZZ[r0:r1,c0:c1]-sz[i])
            valid = (~excluded[r0:r1,c0:c1]) & (gap <= 124)
            if not np.any(valid):
                raise ValueError('No usable terrain samples within 124 m')
            if excluded[i,j]:
                weights = 1/np.maximum(gap[valid],15)**2
                filtered[i,j] = np.average(values[valid], weights=weights)
            elif not gedtm:
                near = valid & (gap <= 63)
                med = np.median(values[near])
                filtered[i,j] = np.clip(raw[i,j],med-2,med+2)
    gX,gZ = np.meshgrid(np.arange(x0,x1+1,STEP),np.arange(z0,z1+1,STEP))
    interpolate = lambda v: np.array([np.interp(gZ[:,0],sz,col) for col in np.array([np.interp(gX[0],sx,row) for row in v]).T]).T
    height = interpolate(filtered)
    applied = []
    if args.corrections:
        correction = json.loads(args.corrections.read_text())
        if correction.get('version') != 1:
            raise ValueError('Expected v1 terrain correction file')
        if correction.get('type') == 'FeatureCollection':
            spots = []
            for note in correction['features']:
                p = note['properties']
                if p['kind'] != 'elevation' or p['confidence'] not in ('surveyed','official'):
                    continue
                if p['datum'] != 'EPSG:3855' or note['geometry']['type'] != 'Point' or not (0 < p['accuracyM'] <= 2):
                    raise ValueError('Terrain spot requires surveyed/official EGM2008 ground and accuracy within 2 m')
                spots.append({**p,'id':note['id'],'point':note['geometry']['coordinates'],'elevation':p['elevationM'],'radius':32})
        elif correction.get('datum') == 'EPSG:3855':
            spots = correction['spots']
        else:
            raise ValueError('Expected EGM2008 metres in legacy spot correction file')
        for spot in spots:
            x,z = local(spot['point'])
            h,r = spot['elevation'],spot['radius']
            if not (x0 <= x <= x1 and z0 <= z <= z1 and 12 <= r <= 100 and 100 < h < 500 and spot['evidence'].startswith('https://') and spot['confidence'] in ('surveyed','official') and spot['id'] not in {row['id'] for row in applied}):
                raise ValueError('Invalid terrain correction')
            delta = h - np.interp(z,gZ[:,0],[np.interp(x,gX[0],row) for row in height])
            if abs(delta) > 10:
                raise ValueError('Correction does not agree with local datum within 10 m')
            t = np.maximum(0,1-np.hypot(gX-x,gZ-z)/r)
            height += delta*t*t*(3-2*t)
            applied.append(spot)
    base = H0
    relative = np.rint((height-base)*100).astype(int)
    campus_mask = geometry_mask(gX,gZ,outline,local)
    source = {
        'id':'gedtm30-v1.2.0' if gedtm else 'copernicus-glo30-2021',
        'product':'GEDTM30 v1.2.0 (OpenGeoHub)' if gedtm else 'Copernicus GLO-30 Public, AWS COG 2021 release',
        'url':args.source_url or (FILES['gedtm-delhi'] if gedtm else URL),
        'citationUrl':'https://doi.org/10.5281/zenodo.18887460' if gedtm else 'https://doi.org/10.5270/ESA-c5d3d65',
        'license':'https://creativecommons.org/licenses/by/4.0/' if gedtm else LICENSE,
        'notice':GEDTM_CITATION if gedtm else NOTICE,
        'accessed':args.accessed,'inputSha256':sha(file),'crs':'EPSG:4326','verticalDatum':'EGM2008 / EPSG:3855',
        'nativeDegrees':native,'nativeMeters':[round(dx,2),round(dz,2)],'bbox':bbox,
        'nativeCampusSamples':int(native_campus.sum()),'nativeNodataCampus':int((native_campus & ~np.isfinite(raw)).sum()),
        'nativeNodataWindow':int((~np.isfinite(raw)).sum()),'declaredNodata':nodata,'nativeMaskedCampus':int((native_campus & excluded).sum()),
        'nativeCampusRange':limits(raw[native_campus & np.isfinite(raw)]),'estimatedCampusRange':limits(height[campus_mask]),
        'estimatedContextRange':limits(height),'method':('Modeled bare earth at source. Linear resampling with no smoothing or structure subtraction; bounded fill if the source has nodata.' if gedtm else 'Masked building, woods and water centers; bounded inverse-distance fill; 63 m median envelope ±2 m; linear resampling. Estimated ground from DSM.'),
        'uncertainty':'Modeled ground. No field control; source spread and DSM residuals do not establish survey accuracy.',
        'referencePeriod':'2006–2015 (product filename and metadata)' if gedtm else 'Copernicus GLO-30 AWS 2021 release',
        'nativeRegistration':'Pixel centers from GeoTIFF transform',
        'processingVersion':2,
        'rasterioVersion':rasterio.__version__,'gdalVersion':rasterio.__gdal_version__,
        'boundaryId':campus['boundaryId'],'processingBufferM':BUFFER
    }
    def aligned(path):
        with rasterio.open(path) as ds:
            values = np.array([r[0] for r in ds.sample(zip(lon+gX.ravel()/mx,lat-gZ.ravel()/METERS),masked=True)]).reshape(height.shape)
            values = values.astype(float)
            values[(~np.isfinite(values)) | (values==ds.nodata) | (np.abs(values)>1e5)] = np.nan
            return values
    dsm = aligned(args.compare) if gedtm and args.compare.exists() else None
    spread = aligned(args.uncertainty) if gedtm and args.uncertainty.exists() else None
    def stats(values):
        return {key:round(float(value),3) for key,value in zip(('min','p05','median','p95','max'),np.nanpercentile(values,[0,5,50,95,100]))}
    if spread is not None:
        source['modelSpreadM'] = stats(spread[campus_mask])
        source['modelSpreadSha256'] = sha(args.uncertainty)
        source['modelSpreadUrl'] = FILES['gedtm-delhi-std']
    if dsm is not None and gedtm:
        source['dsmComparison'] = {'product':'Copernicus GLO-30 AWS 2021 / EGM2008', 'sha256':sha(args.compare),
            'dsmMinusGroundM':stats((dsm-height)[campus_mask]), 'independent':False}
    write_json(args.output, {'version':1,'origin':campus['origin'],'west':x0,'north':z0,'spacing':STEP,'columns':height.shape[1],
      'rows':height.shape[0],'baseM':base,'centimeters':relative.ravel().tolist(),'source':source,'corrections':applied,'encoding':'signed centimeters relative to baseM',
      'localProjection':'WGS84 local equirectangular metric; east X, south Z, up Y','rowOrder':'north-to-south, west-to-east',
      'verticalScale':1,'coverage':'all decoded grid nodes valid'})
    out = args.report_folder
    out.mkdir(parents=True, exist_ok=True)
    compare = interpolate(raw)
    row, column = height.shape[0]//2, height.shape[1]//2
    gy,gx = np.gradient(height,STEP)
    write_json(out/'dem-report.json', {'source':source,'assetSha256':sha(args.output),
        'groundM':stats(height[campus_mask]),'slopePercent':stats((np.hypot(gx,gy)*100)[campus_mask]),
        'northSouthProfile':[{'z':int(z),'rawInterpolatedM':round(float(raw_v),2),'groundM':round(float(v),2)} for z,raw_v,v in zip(gZ[::4,0],compare[::4,column],height[::4,column]) if np.isfinite(raw_v)],
        'eastWestProfile':[{'x':int(x),'rawInterpolatedM':round(float(raw_v),2),'groundM':round(float(v),2)} for x,raw_v,v in zip(gX[0,::4],compare[row,::4],height[row,::4]) if np.isfinite(raw_v)]})
    # Deterministic spatial sampling plus actual estimated campus extrema.
    rows = []
    for i0 in range(0,height.shape[0],height.shape[0]//4):
        for j0 in range(0,height.shape[1],height.shape[1]//5):
            i1,j1=i0+height.shape[0]//4,j0+height.shape[1]//5
            options=np.argwhere(campus_mask[i0:i1,j0:j1])
            if len(options):
                center=np.array([(i1-i0)/2,(j1-j0)/2])
                a,b=options[np.argmin(np.sum((options-center)**2,axis=1))]
                rows.append((int(a+i0),int(b+j0),'spatial grid cell center nearest in-campus node'))
    for func,reason in [(np.argmin,'lowest estimated in-campus node'),(np.argmax,'highest estimated in-campus node')]:
        i,j=np.argwhere(campus_mask)[func(height[campus_mask])]
        rows.append((i,j,reason))
    with (out/'samples.csv').open('w',newline='') as handle:
        writer=csv.writer(handle)
        writer.writerow(['longitude','latitude','sourceInterpolatedM','processedM','dsmNativeNearestM','modelSpreadM','datum','confidence','selection'])
        for i,j,reason in rows:
            writer.writerow([f'{lon+gX[i,j]/mx:.7f}',f'{lat-gZ[i,j]/METERS:.7f}',f'{compare[i,j]:.2f}',f'{height[i,j]:.2f}',
                f'{dsm[i,j]:.2f}' if dsm is not None else '',f'{spread[i,j]:.2f}' if spread is not None else '',
                'EGM2008 / EPSG:3855','modeled ground',reason])
    light = np.clip((.76+gx*.45+gy*.45)/np.sqrt(1+gx*gx+gy*gy),0,1)
    shade = np.clip((height-height.min())/max(1,height.max()-height.min()),0,1)
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 370" width="700" height="370"><rect width="700" height="370" fill="#fff"/>']
    comparison = gedtm and dsm is not None
    delta = np.nan_to_num(dsm-height) if comparison else np.zeros_like(height)
    for j,(name,field) in enumerate((('Estimated elevation · north up',shade),
                                    ('DSM − modeled ground · north up',np.clip(delta/10,-1,1)) if comparison else ('Hillshade · north up',light))):
        svg.append(f'<text x="{12+j*350}" y="22" font-family="sans-serif" font-size="15">{name}</text>')
        scale = min(325/height.shape[1],320/height.shape[0])*2
        for i in range(0,height.shape[0],2):
            for k in range(0,height.shape[1],2):
                t = field[i,k]
                color = f'rgb({int(50+t*175)},{int(110+t*89)},{int(104+t*24)})' if j==0 else f'rgb({int(t*245)},{int(t*245)},{int(t*238)})'
                if j==1 and comparison:
                    neutral = int(240-abs(t)*140)
                    color = f'rgb({240 if t>0 else neutral},{neutral},{240 if t<0 else neutral})'
                svg.append(f'<rect x="{12+j*350+k*scale/2:.2f}" y="{33+i*scale/2:.2f}" width="{scale+.05:.2f}" height="{scale+.05:.2f}" fill="{color}"/>')
        for outer,*_ in rings:
            line = ' '.join(f'{12+j*350+(x-x0)/STEP*scale/2:.2f},{33+(z-z0)/STEP*scale/2:.2f}' for x,z in map(local,outer))
            svg.append(f'<polyline points="{line}" fill="none" stroke="#fff" stroke-width="1"/>')
    svg.append(f'<text x="12" y="359" font-family="sans-serif" font-size="13">EGM2008 · campus {source["estimatedCampusRange"][0]}–{source["estimatedCampusRange"][1]} m · 8 m render nodes{", residual scale −10 to +10 m" if comparison else ""}</text></svg>')
    (out/'elevation.svg').write_text(''.join(svg))
    chart=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 830 480"><rect width="830" height="480" fill="#fff"/>',
           '<text x="18" y="27" font-family="sans-serif" font-size="16">Two centerline cross sections · EGM2008 elevation (m)</text>',
           '<text x="18" y="456" font-family="sans-serif" font-size="13" fill="#285c47">Green · prepared terrain</text>',
           '<text x="253" y="456" font-family="sans-serif" font-size="13" fill="#9b5642">Red · Copernicus DSM nearest native cell</text>']
    lo,hi = floor(float(np.nanmin(height))/5)*5,ceil(float(np.nanmax(height))/5)*5
    for k,(title,new,old) in enumerate((('West to east',height[row],dsm[row] if comparison else compare[row]),
                                      ('North to south',height[:,column],dsm[:,column] if comparison else compare[:,column]))):
        left=60+k*410
        def y(value):return 401-(value-lo)/(hi-lo)*315
        chart.append(f'<text x="{left}" y="59" font-family="sans-serif" font-size="14">{title}</text>')
        for h in range(lo,hi+1,5):
            chart.append(f'<path d="M{left} {y(h):.2f}h340" stroke="#d4dbd3"/><text x="{left-29}" y="{y(h)+4:.2f}" font-family="sans-serif" font-size="11">{h}</text>')
        for color,series in [('#9b5642',old),('#285c47',new)]:
            points=' '.join(f'{left+i*340/(len(series)-1):.2f},{y(h):.2f}' for i,h in enumerate(series) if np.isfinite(h))
            chart.append(f'<polyline points="{points}" fill="none" stroke="{color}" stroke-width="1.6"/>')
    chart.append('</svg>')
    (out/'profiles.svg').write_text(''.join(chart))
    print(json.dumps(source, ensure_ascii=False))

if __name__ == '__main__':
    main()
