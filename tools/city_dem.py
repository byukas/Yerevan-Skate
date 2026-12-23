"""Build common 20 m DEM lattice of Yerevan by the same Terrarium conversion as 2.7."""
from pathlib import Path
from hashlib import sha256
import numpy as np
from scipy.ndimage import gaussian_filter,map_coordinates
from PIL import Image
from urllib.request import urlopen, Request
import math, json, io
from city_bounds import MX,MZ,LON,LAT,SIZE

def loadtiles(folder,source,fetch=False):
    layers=[]
    hashes={}
    for j in range(1546,1550):
        strip=[]
        for i in range(2552,2556):
            name='%d_%d.png'%(i,j)
            path=folder/name
            if i==2554 and j in [1547,1548]:
                cached=source/('north.png' if j==1547 else 'south.png')
                if cached.exists():path=cached
            url=f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/{i}/{j}.png'
            try:
                missing=not path.is_file()
                if missing and not fetch:raise FileNotFoundError(path)
                if missing:
                    with urlopen(Request(url,headers={'User-Agent':'Yerevan-Skate/offline-map-compiler'}),timeout=8) as res:
                        data=res.read(512000)
                else:data=path.read_bytes()
                im=Image.open(io.BytesIO(data))
                assert im.size==(256,256) and im.format=='PNG' and im.mode=='RGB'
                rgb=np.array(im,dtype=float)
                tile=rgb[:,:,0]*256+rgb[:,:,1]+rgb[:,:,2]/256-32768
                assert np.isfinite(tile).all() and 450<tile.min() and tile.max()<3400
                print(name,tile.min(),tile.max(),len(data),flush=True)
                if missing:path.write_bytes(data)
                hashes[name]=sha256(data).hexdigest()
                strip.append(tile)
            except Exception as exc:
                print('FAIL',url,repr(exc),flush=True)
        if len(strip)==4:layers.append(np.hstack(strip))
    assert len(layers)==4, 'Incomplete DEM coverage'
    expected=Path(__file__).with_name('city_dem_sha256.json')
    if expected.is_file():assert hashes==json.loads(expected.read_text()), 'Terrarium tile has changed'
    if fetch:(folder/'sha256.json').write_text(json.dumps(hashes,indent=2))
    return np.vstack(layers)

def build(raw,core,bounds):
    x0,z0,x1,z1=bounds
    smooth=gaussian_filter(raw,1.32)
    xx,zz=np.meshgrid(np.arange(x0,x1+1,20),np.arange(z0,z1+1,20))
    lon=LON+xx/MX; lat=np.radians(LAT-zz/MZ)
    i=((lon+180)/360*4096-2552)*256-.5
    j=((1-np.arcsinh(np.tan(lat))/math.pi)*2048-1546)*256-.5
    assert min(i.min(),j.min())>6 and max(i.max(),j.max())<1018
    grid=np.round(map_coordinates(smooth,[j,i],order=3),2)
    dem=core['dem']
    row=(core['z0']-z0)//20; col=(core['x0']-x0)//20
    view=grid[row:row+dem['rows'],col:col+dem['columns']]
    legacy=np.array(dem['heights']).reshape(view.shape)
    diff=abs(view-legacy)
    print('Elevations:',grid.min(),grid.max(),'legacy delta',diff.max(), 'changed', np.count_nonzero(diff))
    assert diff.max()<.1
    view[:]=legacy
    return grid

if __name__=='__main__':
    import sys
    loadtiles(Path(sys.argv[1]),Path(sys.argv[2]),True)

