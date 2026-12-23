"""Street ambience outside the historical kernel.
Deterministic stylised furniture and parked-car poses, screened against the
actual rendered asphalt and junction pads. Walking animation follows mapped
footways, not inferred sidewalks or fictitious navigation links.
"""
import sys,math,random
from pathlib import Path
from collections import defaultdict
from shapely import LineString,Point,Polygon,STRtree,prepare
from shapely.ops import linemerge
from shapely.geometry import shape
from streets import pad_pose,frame,tangent,pieces,WALK,masks,bench_pose
from city_extract import read,write,CORE


def fit(public,work):
    data=read(work/'geometry.json')
    legacy=read(public/'kentron.json')
    tr=read(work/'traffic.json')
    raw=read(work/'tags.json')
    city=shape(read(work/'bounds.json')[0]['geometry'])
    for k in ('roads','buildings','trees'):data[k]+=legacy[k]
    mask,_,pads,water=masks(data,raw['surfaces'])
    crossing=[frame(x,z,a,b+.55,w+3.2,s) for x,z,a,w,b,s,*_ in tr['crossings']+legacy['crossings']]
    streets=STRtree(mask+pads+crossing)
    walks=STRtree([LineString(p) for _,k,w,p,_ in data['roads'] if k in WALK and k not in ('track','bus_stop')])
    obstacles=[Polygon(r[0],r[1:]).buffer(0) for _,_,_,r,_ in data['buildings']]+water
    obstacles.extend(Point(x,z).buffer(.34,quad_segs=3) for x,z,*_ in data['trees'])
    houses=STRtree(obstacles)
    cars=STRtree([LineString(t[0]) for t in tr['cars']+legacy['cars']])
    print('Static checks',len(streets.geometries),len(obstacles),len(cars.geometries),flush=True)
    occupied=defaultdict(list)
    furniture,parked=[],[]
    def clear(x,z,area):
        i,j=math.floor(x/9),math.floor(z/9)
        if any(area.distance(o)<.22 for a in range(i-1,i+2) for b in range(j-1,j+2) for o in occupied[a,b]):return False
        occupied[i,j].append(area)
        return True
    def hit(tree,body,radius):return len(tree.query(body,predicate='dwithin',distance=radius))
    def free(body,parking=False):
        return not (hit(streets,body,.30) or hit(houses,body,.24) or hit(walks,body,.70)
                    or hit(cars,body,2.74 if parking else 1.60))
    rng=random.Random(280)
    avoid=CORE.buffer(6);prepare(avoid)
    prepare(city)
    installed=[]
    for wid,k,w,p,name in sorted(data['roads'],key=lambda r:-r[2]):
        if k not in ('pedestrian','residential','secondary','primary','tertiary','living_street') or w<4.1:continue
        t=raw['tags'][wid.split(':')[0]]
        if t.get('access') in ('private','no') or t.get('bridge')=='yes':continue
        line=LineString(p)
        if line.length<18 or avoid.covers(line):continue
        gap=28 if name else 37
        for d in range(13,int(line.length)-5,gap):
            xy=line.interpolate(d)
            if avoid.covers(xy) or not city.covers(xy):continue
            x,z=xy.coords[0]
            a=round(tangent(line,d),5)
            dx,dz=math.cos(a),math.sin(a)
            for s in (1,-1):
                v=(w*.5+1.38)*s
                X,Z=round(x-dz*v,2),round(z+dx*v,2)
                if CORE.covers(Point(X,Z)):continue
                typ=rng.randrange(7)
                lo=-3.54 if typ in (1,4) else (-2.12 if typ==2 else -1.78)
                hi=3.78 if typ in (1,3) else .35
                h=(lo+hi)/2
                body=frame(X+dx*h,Z+dz*h,a,hi-lo,.91)
                if free(body) and clear(X,Z,body):
                    furniture.append([X,Z,a,s,typ]);installed.append(body)
                if k=='pedestrian' or rng.random()>.33:continue
                px,pz=round(X+dx*7.5-dz*s*.68,2),round(Z+dz*7.5+dx*s*.68,2)
                if CORE.covers(Point(px,pz)):continue
                angle=round(math.atan2(-dx,-dz)+(math.pi if s<0 else 0),5)
                pad=[px,pz,angle]
                obstacle=pad_pose(pad)
                if free(obstacle,True) and clear(px,pz,obstacle):
                    parked.append(pad);installed.append(obstacle)
    print('Lamp groups:',len(furniture),'benches',sum(q[-1] in (1,3) for q in furniture),'parked',len(parked),flush=True)
    blockers=STRtree(obstacles+installed)
    paths=defaultdict(list)
    for wid,k,w,p,name in data['roads']:
        if k not in ('footway','path','pedestrian') or len(p)<2:continue
        t=raw['tags'][wid.split(':')[0]]
        if t.get('access') in ('private','no') or t.get('foot')=='no':continue
        line=LineString(p)
        if CORE.covers(line):continue
        paths[k=='pedestrian' and w>=6].extend(pieces(line.difference(CORE)))
    walkers=[]
    for wide,lines in paths.items():
        for path in pieces(linemerge(lines)):
            if path.length<16:continue
            for off in ([-1.65,1.65] if wide else [0]):
                walk=path.offset_curve(off) if off else path
                for i in sorted(blockers.query(walk,predicate='dwithin',distance=.39)):
                    walk=walk.difference(blockers.geometries[i].buffer(.40,quad_segs=4))
                    if walk.is_empty:break
                for sub in pieces(walk):
                    if sub.length<16:continue
                    pts=[[round(x,3),round(z,3)] for x,z in sub.simplify(.05).coords]
                    walkers.append([pts,round(rng.uniform(.95,1.52),3),rng.randint(17,29),round(rng.uniform(0,13),3)])
    print('Mapped walking routes:',len(walkers),flush=True)
    write(work/'props.json',{'furniture':furniture,'parked':parked,'walks':walkers})

if __name__=='__main__':fit(*map(Path,sys.argv[1:]))

