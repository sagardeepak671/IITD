#!/usr/bin/env python3
"""Optional Sentinel-2 broad land-cover comparison. No imagery enters the runtime."""
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import rasterio
from rasterio.features import geometry_mask
from rasterio.warp import Resampling, reproject, transform_bounds, transform_geom
from rasterio.windows import from_bounds

ITEM='https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2C_43RGM_20250408_0_L2A'
CACHE=Path('data/raw')
OUT=Path('artifacts/accuracy')
metadata=CACHE/'sentinel-campus-item.json'
if not metadata.exists():
    with urlopen(ITEM,timeout=20) as response:
        metadata.write_bytes(response.read(1_000_000))
item=json.loads(metadata.read_text())
meta=json.loads(Path('public/data/terrain.json').read_text())
campus=json.loads(Path('public/data/campus.json').read_text())
rasters={}
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='22', VSI_CACHE='TRUE',
                  CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif'):
    for band in ('red','nir','scl'):
        asset=item['assets'][band]
        local=CACHE/f'sentinel-campus-{band}.tif'
        if not local.exists():
            with rasterio.open(asset['href']) as ds:
                bbox=transform_bounds(4326,ds.crs,*meta['source']['bbox'])
                win=from_bounds(*bbox,ds.transform).round_offsets().round_lengths()
                data=ds.read(1,window=win)
                profile=ds.profile.copy()
                for k in ('blockxsize','blockysize','interleave','tiled'):profile.pop(k,None)
                profile.update(width=data.shape[1],height=data.shape[0],transform=ds.window_transform(win),compress='deflate')
                tmp=local.with_suffix('.tmp.tif')
                with rasterio.open(tmp,'w',**profile) as out:out.write(data,1)
                tmp.replace(local)
        with rasterio.open(local) as ds:
            rasters[band]=(ds.read(1),ds.transform,ds.crs)
red,transform,crs=rasters['red']
nir,nt,nc=rasters['nir']
if nt!=transform or nc!=crs or red.shape!=nir.shape:
    raise ValueError('Sentinel red and NIR grids are not aligned')
scl,st,sc=rasters['scl']
mask=np.zeros(red.shape,dtype='uint8')
reproject(scl,mask,src_transform=st,src_crs=sc,dst_transform=transform,dst_crs=crs,resampling=Resampling.nearest)
def reflectance(samples,band):
    properties=item['assets'][band]['raster:bands'][0]
    offset=0 if item['properties'].get('earthsearch:boa_offset_applied') else properties['offset']
    return samples.astype('float32')*properties['scale']+offset
r,n=reflectance(red,'red'),reflectance(nir,'nir')
good=np.isin(mask,[4,5,6]) & (red>0) & (nir>0) & (n>=0) & (r>=0) & (n+r>.025)
ndvi=np.divide(n-r,n+r,out=np.zeros_like(n),where=good)
def area(geometry):
    projected=transform_geom('EPSG:4326',crs,geometry)
    return geometry_mask([projected],out_shape=red.shape,transform=transform,invert=True)
boundary=area(campus['campusBoundary'])
park=np.zeros_like(boundary)
buildings=np.zeros_like(boundary)
for a in campus['areas']:
    if a['kind'] in ('green','woods'):park |= area(a['geometry'])
for b in campus['buildings']:buildings |= area(b['geometry'])
def stats(where):
    values=ndvi[where & good]
    return {'pixels':int(where.sum()),'usable':int(len(values)),'medianNdvi':round(float(np.median(values)),3) if len(values) else None,
        'shareNdviAtLeast045':round(float((values>=.45).mean()),3) if len(values) else None}
report={'source':ITEM,'scene':item['id'],'acquired':item['properties']['datetime'],'retrieved':'2026-11-27',
    'license':'https://registry.opendata.aws/sentinel-2-l2a-cogs/','attribution':'Contains modified Copernicus Sentinel data (2025)',
    'coordinateSystem':str(crs),'nativePixelsM':[10,10],'sclNativeM':20,'sclKept':[4,5,6],
    'method':'Red/NIR reflectance using STAC scaling and earthsearch:boa_offset_applied; nearest-neighbour SCL mask. Single scene, no positional shift or object extraction.',
    'assetUrls':{k:item['assets'][k]['href'] for k in rasters},
    'sha256':{k:hashlib.sha256((CACHE/f'sentinel-campus-{k}.tif').read_bytes()).hexdigest() for k in rasters},
    'coverage':{'campus':stats(boundary),'mappedGreen':stats(boundary & park),'mappedBuildingFootprints':stats(boundary & buildings)}}
OUT.mkdir(parents=True,exist_ok=True)
(OUT/'land-cover.json').write_text(json.dumps(report,indent=2)+'\n')
t=np.clip((ndvi+.10)/.8,0,1)
rgb=np.stack([195-116*t,170+27*t,145-66*t]).astype('uint8')
rgb[:,~good]=np.array([118,125,133])[:,None]
edge=boundary & ~(np.roll(boundary,1,0)&np.roll(boundary,-1,0)&np.roll(boundary,1,1)&np.roll(boundary,-1,1))
rgb[:,edge]=255
with rasterio.open(OUT/'sentinel-ndvi.png','w',driver='PNG',width=red.shape[1],height=red.shape[0],count=3,dtype='uint8') as out:
    out.write(rgb)
print(json.dumps(report['coverage']))
