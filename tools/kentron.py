"""Optional import: python3 tools/kentron.py path/to/yerevan-1.4/public/data
No road generation. Keep all 48 cells of the same OSM snapshot and its height field.
Conversion requires Python 3.10+ and shapely >=2, not used by the game or npm build.
"""
import json, math, random, sys
from pathlib import Path
from shapely import Polygon, Point, LineString, STRtree
src=Path(sys.argv[1])
load=lambda n:json.loads((src/(n+'.json')).read_text())
m=load('manifest')
tiles=[load('tiles/'+o['id']) for o in m.pop('tiles')]
for key in ('buildings','roads','trees'):
    m[key]=[v for t in tiles for v in t[key]]
mob=load('mobility')
for key in ('walks','cars'):
    m[key]=[[v['p'],v['v'],v['gap'],v['phase']] for v in mob[key] if len(v['p'])>1]
# Keep exact rings for solid collision and roofing. Geometric flags are decorative only.
house=STRtree([Polygon(r[0],r[1:]) for _,_,_,r,_ in m['buildings']])
streets=[(LineString(p),w) for _,k,w,p,_ in m['roads'] if k not in ('steps','footway','path','pedestrian','track') and len(p)>1]
asphalt=STRtree([q.buffer(w*.5+.19) for q,w in streets])
spots=set()
def ok(x,z,n):
    p=Point(x,z)
    return not len(house.query(p,predicate='dwithin',distance=n)) and not len(asphalt.query(p,predicate='intersects'))
def safe(x,z):
    return not (68<x<110 and -158<z<-102 or -84<x<-72 and 575<z<693 or abs(x-(76-.085*z))<7.4 and -20<z<340 or 90<x<106 and -666<z<-506 and abs(x-(93+(-z-509)*.0714))<2)
def point(q,s):
    x,z=q.interpolate(s).coords[0]
    i,j=q.interpolate(max(0,s-.5)).coords[0]
    a,b=q.interpolate(min(q.length,s+.5)).coords[0]
    return x,z,math.atan2(b-j,a-i)
random.seed(244)
m['furniture']=[]
m['parked']=[]
for _,k,w,path,label in sorted(m['roads'],key=lambda q:-q[2]):
    if k in ('garage','footway','steps','path','service','track','bus_stop') or len(path)<2 or w<3.25: continue
    q=LineString(path)
    for i in range(11,int(q.length),23):
        x,z,a=point(q,i)
        for side in [1,-1]:
            sn,cs=math.sin(a),math.cos(a)
            lateral=w*.5+(0.92 if k!='pedestrian' else -1.1)
            X,Z=x-sn*side*lateral,z+cs*side*lateral
            loc=(round(X/8),round(Z/8))
            if loc in spots or not safe(X,Z) or not ok(X,Z,.76):continue
            spots.add(loc)
            m['furniture'].append([round(X,2),round(Z,2),round(a,4),side,random.randrange(7)])
            if k=='pedestrian' or w<4 or random.random()>.30: continue
            v=w*.5+1.24
            X,Z=x-sn*side*v+cs*6,z+cs*side*v+sn*6
            if all(ok(X+cs*n,Z+sn*n,1.4) and safe(X+cs*n,Z+sn*n) for n in (-2,0,2)):
                m['parked'].append([round(X,2),round(Z,2),round(math.atan2(-cs,-sn)+(math.pi if side<0 else 0),4)])
# The west bank of Tamanyan has the same two pavement bays as the circulation demo.
for z in [-533,-575,-637]:
    x=91.7+(-z-510)*.074+3.42
    if ok(x,z,1.25):m['parked'].append([round(x,2),z,3.071])
for key in ('trees','cars','walks','roads','buildings','furniture','parked'):
    print(key,len(m[key]))
Path('public/kentron.json').write_text(json.dumps(m,ensure_ascii=False,separators=(',',':')))
