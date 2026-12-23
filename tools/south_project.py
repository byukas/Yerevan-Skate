"""Offline compiler from WGS84 OSM GeoJSON and two Terrarium tiles. See SOUTH.md."""
from dataclasses import dataclass
from math import pi
from zlib import crc32
from PIL import Image
from shapely.geometry import shape
from shapely.affinity import affine_transform
from scipy.ndimage import gaussian_filter, map_coordinates
import numpy as np
import re
LON,LAT=44.514,40.184
MX,MZ=85167.,111040.
ZOOM=12
T=400
W,H=6,13
X0,Z0=-1200,-1600
def num(v,default=0):
    m=re.match(r'^(\d+(?:\.\d+)?)',str(v))
    return float(m[1]) if m else default
def clean(poly):
    # Repeated vertices are removed at a centimetre scale, not by snapping to a block grid.
    pts=[]
    for x,z in poly.coords:
        xy=[round(x,2),round(z,2)]
        if not pts or pts[-1]!=xy:pts.append(xy)
    if pts and pts[0]==pts[-1]:pts.pop()
    return pts
def terrain(paths):
    rasters=[np.array(Image.open(p).convert('RGB'),dtype=float) for p in paths]
    raw=np.vstack(rasters)
    values=raw[:,:,0]*256+raw[:,:,1]+raw[:,:,2]/256-32768
    # Remove building-length noise from coarse satellite measurements; not curb elevation.
    smooth=gaussian_filter(values,1.32)
    xx,zz=np.meshgrid(np.arange(X0,X0+W*T+1,20),np.arange(Z0,Z0+H*T+1,20))
    lon=LON+xx/MX; lat=np.radians(LAT-zz/MZ)
    i=((lon+180)/360*(2**ZOOM)-2554)*256-.5
    j=((1-np.arcsinh(np.tan(lat))/pi)/2*(2**ZOOM)-1547)*256-.5
    assert j.min()>0 and j.max()<512 and i.min()>0 and i.max()<256
    elev=map_coordinates(smooth,[j,i],order=3)
    print('Terrain range in metres:',elev.min(),elev.max(),flush=True)
    return dict(step=20,columns=xx.shape[1],rows=xx.shape[0],heights=np.round(elev,2).ravel().tolist())
@dataclass
class Feature:
    id:str
    p:dict
    g:object
    kind:str
    h:float
    seed:int
    width:float
def features(src):
    for f in src['features']:
        p=f['properties']
        if str(p.get('layer','0')).startswith('-'):continue
        g=affine_transform(shape(f['geometry']),[MX,0,0,-MZ,-LON*MX,LAT*MZ])
        seed=crc32(f['id'].encode())
        hid=p.get('highway')
        h=w=0.
        if g.geom_type=='Point':
            if p.get('natural')=='tree':kind='tree';h=max(3,min(20,num(p.get('height'),5+(seed%57)/10)))
            elif hid=='crossing':kind='cross'
            else: continue
        elif g.geom_type=='LineString':
            if hid:
                if hid in ('footway','path','steps','cycleway','pedestrian','bridleway'):
                    kind='walk'
                    w=num(p.get('width'),{'steps':2.9,'pedestrian':7,'path':1.5}.get(hid,2.1))
                    if p.get('name:en')=='Northern Avenue' and g.centroid.y>-110:w=20.5
                else:
                    kind='road'
                    standard={'trunk':11.5,'trunk_link':6,'primary':10.8,'secondary':9,'primary_link':6,
                              'secondary_link':5.8,'tertiary':7.8,'residential':6.6,'service':4,'track':2.7}
                    w=num(p.get('width'),max(3.5,num(p.get('lanes'))*3.08) if 'lanes' in p else standard.get(hid,5.5))
                    if p.get('name:en')=='Republic Square': w=18.7
                w=min(25,max(w,.7))
            else:continue
        elif p.get('building'):
            kind='bld'
            if g.area<2.0:continue
            levels=num(p.get('building:levels'))
            guess=3.8 if g.area<57 else (6.7 if g.area<170 else (11+seed%8 if g.area<600 else 17+seed%7))
            if p['building'] in ['garages','garage','kiosk','roof','service','shed']:guess=3.6
            if p['building'] in ['house','detached']:guess=5.8
            if p['building'] in ['apartments','office']:guess=19+seed%6
            if f['id']=='w31854855':guess=22
            h=num(p.get('height'),levels*3.25+1.1 if levels else guess)
            if f['id']=='r1267677':h=18
            if f['id']=='r2983284':h=15.6
            if f['id'] in ('w482593803','w31664493'):h=19
            h=min(110,max(2.8,h))
        elif p.get('building:part'): continue # avoid duplicating the building shell
        elif p.get('natural')=='water' or p.get('amenity')=='fountain' or p.get('leisure')=='swimming_pool':kind='water'
        elif p.get('place') or p.get('area:highway') in ('pedestrian','footway','traffic_island','steps') or hid:kind='plaza'
        elif p.get('area:highway')=='yes':kind='asphalt'
        elif p.get('amenity')=='parking':kind='parking'
        elif p.get('leisure')=='pitch': kind='pitch'
        else: kind='green'
        yield Feature(f['id'],p,g,kind,round(h,2),seed,w)
