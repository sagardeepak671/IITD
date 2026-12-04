#!/usr/bin/env python3
"""Cache only the Hauz Khas windows of the official OpenGeoHub COGs."""
import argparse
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import Window, from_bounds

ROOT = 'https://s3.opengeohub.org/global/dtm/v1.2/'
FILES = {
    'gedtm-delhi': ROOT+'gedtm_rf_m_30m_s_20060101_20151231_go_epsg.4326.3855_v1.2.tif',
    'gedtm-delhi-std': ROOT+'gedtm_rf_std_30m_s_20060101_20151231_go_epsg.4326.3855_v1.2.tif',
}
# Contains the OSM AOI (way 283148869), the render buffer and source sampling margin.
BOUNDS = (77.173,28.534,77.207,28.556)

def acquire(name, url, refresh=False):
    path = Path('data/raw')/(name+'.tif')
    if path.exists() and not refresh:
        return
    path.parent.mkdir(exist_ok=True,parents=True)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='20',
                      VSI_CACHE='TRUE', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif'):
        with rasterio.open(url) as raster:
            w = from_bounds(*BOUNDS,raster.transform)
            window = Window(int(w.col_off),int(w.row_off),int(w.width)+2,int(w.height)+2)
            heights = raster.read(1, window=window, masked=True)
            if raster.crs.to_epsg()!=4326 or raster.tags().get('VERTICAL_DATUM')!='EGM2008/EPSG:3855' or np.ma.getmaskarray(heights).any() or not np.isfinite(heights).all():
                raise ValueError('Unexpected GEDTM30 CRS, vertical datum or incomplete Delhi coverage')
            profile = raster.profile.copy()
            for key in ('blockxsize','blockysize','tiled','interleave'):
                profile.pop(key,None)
            profile.update(width=heights.shape[1],height=heights.shape[0],transform=raster.window_transform(window),
                           compress='deflate')
            temp = path.with_suffix('.tmp.tif')
            with rasterio.open(temp,'w',**profile) as target:
                target.write(heights.data,1)
            temp.replace(path)
    print(f'{path} · {path.stat().st_size} bytes · {heights.shape[1]} × {heights.shape[0]}')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--refresh',action='store_true')
    args=parser.parse_args()
    for name,url in FILES.items():
        acquire(name,url,args.refresh)
