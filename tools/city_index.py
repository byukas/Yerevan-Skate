"""Authoritative city manifest, district destinations and the low-bandwidth map layer."""
from pathlib import Path
import math, gzip, json, sys
from collections import defaultdict,Counter
from shapely import Point,LineString,Polygon,STRtree,box,union_all,prepare
from shapely.geometry import shape
from city_extract import read,write,rings,CORE
from city_bounds import SIZE,LON,LAT,MX,MZ,CITY

BOUNDS=[-13600,-7200,9600,13600]
MAJOR={'primary','secondary','tertiary','trunk','trunk_link','primary_link','motorway','motorway_link','secondary_link','tertiary_link'}
def compress(path,obj):
    raw=json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
    path.write_bytes(gzip.compress(raw,compresslevel=8,mtime=0))

def tilekeys(city):
    grid=city.buffer(120,quad_segs=6)
    prepare(grid)
    x0,z0,x1,z1=BOUNDS
    for x in range(x0,x1,SIZE):
        for z in range(z0,z1,SIZE):
            q=box(x,z,x+SIZE,z+SIZE)
            if grid.intersects(q) and (not CORE.covers(q) or z==-1600):yield (x//SIZE,z//SIZE)

def components(roads):
    # Join only actual shared road vertices, never nearby geometry or overpasses.
    p=list(range(len(roads)))
    def find(i):
        while p[i]!=i:
            p[i]=p[p[i]]
            i=p[i]
        return i
    vertex={}
    for i,r in enumerate(roads):
        for xy in r[3]:
            key=tuple(xy)
            j=vertex.setdefault(key,i)
            a,b=find(i),find(j)
            if a!=b:p[a]=b
    labels=[find(i) for i in range(len(p))]
    c=Counter(labels)
    print('way components',len(c),'largest',c.most_common(6))
    return labels,c.most_common(1)[0][0]

def choose(feat,roads,lines,conn,main,houses,tags):
    d=shape(feat['geometry']);prepare(d)
    single=max(d.geoms,key=lambda q:q.area)
    priorities={'r13404218':(93,-530),'r13404215':(-1650,5100),'r13404214':(3660,8000),
                'r13404216':(1470,4060),'r13404217':(2190,55),'r13404219':(-5400,1450),
                'r13404220':(4400,-1070),'r13404250':(4450,-4070),'r13404296':(1630,-3300),
                'r13404297':(-1290,-3030),'r13404298':(-3150,-4140),'r13404299':(-5570,-2240)}
    target=Point(priorities.get(feat['id'],single.centroid.coords[0]))
    best=None
    hits=0
    candidates=lines.query(d,predicate='intersects')
    for i in sorted(candidates):
        if conn[i]!=main:continue
        hits+=1
        wid,kind,w,path,name=roads[i]
        if kind not in ('secondary','tertiary','primary','residential','pedestrian') or not name or w<5.2:continue
        t=tags[wid.split(':')[0]]
        if t.get('access') in ('no','private') or t.get('foot')=='no' or t.get('bridge')=='yes':continue
        if feat['id']!='r13404218' and CORE.covers(lines.geometries[i]):continue
        if lines.geometries[i].length<56:continue
        for a,b in zip(path,path[1:]):
            length=math.dist(a,b)
            if length<25:continue
            q=Point((a[0]+b[0])/2,(a[1]+b[1])/2)
            score=q.distance(target)+({'primary':10,'secondary':0,'tertiary':100,'residential':350,'pedestrian':-85}[kind])-min(length,145)*1.5
            if best and score>best[0]:continue
            if not d.contains(q) or d.boundary.distance(q)<85:continue
            if len(houses.query(q,predicate='dwithin',distance=6)):continue
            if feat['id']!='r13404218' and CORE.distance(q)<65:continue
            angle=math.atan2(b[0]-a[0],a[1]-b[1])
            corridor=LineString([(q.x+math.sin(angle)*s,q.y-math.cos(angle)*s) for s in (-12,24)])
            if len(houses.query(corridor,predicate='dwithin',distance=2.6)):continue
            best=(score,dict(id=feat['id'],name=feat['name'],hy=feat['hy'],x=round(q.x,2),z=round(q.y,2),a=round(angle,5),road=name,way=wid))
    assert best, feat['name']
    print(feat['name'],len(candidates),'in network',hits,best[1])
    return best[1]

def make(public,work,out):
    core=read(public/'kentron.json')
    ext=read(work/'geometry.json')
    tags=read(work/'tags.json')['tags']
    feats=read(work/'bounds.json')
    city=shape(feats[0]['geometry'])
    diff=city.symmetric_difference(union_all([shape(f['geometry']) for f in feats[1:]])).area
    assert diff<.01 and len(feats)==13
    keys=list(tilekeys(city))
    roads=core['roads']+ext['roads']
    lines=STRtree([LineString(p) for _,_,_,p,_ in roads])
    houses=STRtree([Polygon(r[0],r[1:]) for _,_,_,r,_ in core['buildings']+ext['buildings']])
    labels,main=components(roads)
    districts=[choose(f,roads,lines,labels,main,houses,tags) for f in feats[1:]]
    overview=[]
    for r in roads:
        if r[1] in MAJOR or (r[1] in ('residential','pedestrian','living_street','unclassified') and r[-1]):
            overview.append(r)
    compress(out/'overview.json.gz',overview)
    stats=dict(buildings=len(ext['buildings'])+len(core['buildings']),roads=len(roads),trees=len(ext['trees'])+len(core['trees']),
               overview=len(overview),districts=len(feats)-1,area=round(city.area/1e6,4))
    obj=dict(format=1,source=core['source'],timestamp=core['timestamp'],license='https://www.openstreetmap.org/copyright',
             relation='r'+str(CITY),tile=SIZE,tiles=keys,bounds=BOUNDS,origin=[LON,LAT],scale=[MX,MZ],
             polygons=[rings(g) for g in city.geoms],districts=districts,directory=(out/'frontages.json.gz').is_file(),stats=stats)
    print('grid',len(keys),'tiles',stats)
    write(out/'index.json',obj)
    print('Overview bytes:',(out/'overview.json.gz').stat().st_size)

if __name__=='__main__':make(*map(Path,sys.argv[1:]))

