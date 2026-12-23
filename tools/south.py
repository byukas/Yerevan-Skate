"""Append the contiguous 2 km southern sector to the 2.6 Kentron database.
Offline only. Run with the documented matching Armenia PBF, DEM and Overpass clip.
The legacy database supplies original mission-area fixtures and pedestrian paths.
"""
from collections import defaultdict
from pathlib import Path
from hashlib import sha256
import argparse
import json
import math
import random
from shapely import LineString, Point, Polygon, STRtree, box
from shapely.ops import linemerge

import south_extract
import south_project as projection
import streets

BASE='ea3fd16fa58dc6810504e07f32f17cbbddae4238724e270c5e9da71ba937d692'
PBF='27358b5a8907a6348af781ef67874ad26c9867cf7dfb85b0b422eab5b6dbd01e'
NORTH='8a32f998e6b742c4fb57a075d1d16e917390424849655b61708691c613d9c97d'
SOUTH='0702dab196d14224d88217de04b291567ad09f5201d962a50f752b7208ea17ae'
WEST, EAST, NORTH_EDGE, SOUTH_EDGE, SEAM = -1200, 1200, -1600, 3600, 1600
STAMP='2026-12-11T21:21:20Z'
ALLOWED={'footway','pedestrian','path'}
LOAD=lambda p:json.loads(p.read_text(encoding='utf8'))


def save(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf8')


def footprint(g):
    return [q for q in (projection.clean(r) for r in [g.exterior,*g.interiors]) if len(q)>=3]


def append_map(core,geo,north,south):
    """Preserve source indices and centimetre precision, extend lines cut at the old rim."""
    assert core['timestamp']==geo['timestamp']==STAMP
    assert (core['origin'],core['scale'])==([44.514,40.184],[85167,111040])
    assert [core[k] for k in ('cols','rows','tile','x0','z0')]==[6,8,400,-1200,-1600]
    data={k:core[k] for k in ('source','timestamp','origin','scale','x0','z0','tile','cols')}
    data['rows']=13
    dem=projection.terrain([north,south])
    assert (dem['columns'],dem['rows'])==(121,261)
    assert dem['heights'][:len(core['dem']['heights'])]==core['dem']['heights']
    data['dem']=dem
    houses,roads,trees,surfaces={},{},[],[]
    kinds={'green':'Газон','pitch':'Газон','water':'Вода','plaza':'Плитка','asphalt':'Асфальт','parking':'Асфальт'}
    for item in projection.features(geo):
        p,g,k=item.p,item.g,item.kind
        if k in kinds:
            rings=footprint(g)
            if rings:surfaces.append([kinds[k],rings])
            continue
        if k not in ('tree','bld','road','walk'):continue
        c=g.centroid
        if not (WEST<=c.x<EAST and NORTH_EDGE<=c.y<SOUTH_EDGE):continue
        if k=='tree':
            if c.y>=SEAM:trees.append([round(c.x,1),round(c.y,1),item.h,item.seed%127])
        elif k=='bld':
            rings=footprint(g)
            if rings:houses[item.id]=[item.id,item.h,item.seed%10007,rings,p.get('building','yes')]
        else:
            path=projection.clean(g)
            if len(path)<2:continue
            if g.is_closed and c.y>=SEAM and len(path)>2:path.append(path[0])
            label=p.get('name:ru','')
            if not label and c.y>=SEAM:label=p.get('name:hy') or p.get('name') or p.get('name:en','')
            # The engine's nearest pedestrian class is stairs. A short OSM
            # ladder must never become a 5.5 m asphalt road with lane paint.
            highway,width=p['highway'],round(item.width,1)
            if highway=='ladder':
                highway,width='steps',.85
            roads[item.id]=[item.id,highway,width,path,label]
    for row in core['buildings']:
        assert houses.pop(row[0],row)==row, row[0]
    data['buildings']=core['buildings']+list(houses.values())
    data['trees']=core['trees']+trees
    joined=[]
    for row in core['roads']:
        ext=roads.pop(row[0],row)
        if row!=ext:
            assert any(q[1] > SEAM-10 for q in row[3]), (row,ext)
            joined.append(ext)
        else:joined.append(row)
    data['roads']=joined+list(roads.values())
    data['walks']=core['walks'].copy()
    data['parked']=core['parked'].copy()
    data['furniture']=core['furniture'].copy()
    assert len({b[0] for b in data['buildings']})==len(data['buildings'])
    assert len({r[0] for r in data['roads']})==len(data['roads'])
    print('Base geometry:', {k:len(data[k]) for k in ('buildings','roads','trees')}, 'named',sum(bool(r[4]) for r in data['roads']))
    return data,surfaces


def street_props(m):
    """Only propose new street furniture in the extension; re-test against final lanes below."""
    houses=STRtree([Polygon(r[0],r[1:]).buffer(0) for _,_,_,r,_ in m['buildings']])
    asphalt=STRtree([LineString(p).buffer(w*.5+.19) for _,k,w,p,_ in m['roads'] if k not in streets.WALK])
    occupied={(round(x/8),round(z/8)) for x,z,*_ in m['furniture']}
    rand=random.Random(276)
    def ok(x,z,d):
        p=Point(x,z)
        return (WEST+2<x<EAST-2 and SEAM<=z<SOUTH_EDGE-2
                and not len(houses.query(p,predicate='dwithin',distance=d))
                and not len(asphalt.query(p,predicate='intersects'))
                and (x+381.67)**2+(z-3190.78)**2>12**2)
    for _,kind,w,path,_ in sorted(m['roads'],key=lambda r:-r[2]):
        if kind in ('garage','footway','steps','path','service','track','bus_stop') or w<3.25:continue
        if max(v[1] for v in path)<SEAM-14:continue
        line=LineString(path)
        for d in range(11,int(line.length),23):
            x,z=line.interpolate(d).coords[0]
            a=streets.tangent(line,d,.5)
            sn,cs=math.sin(a),math.cos(a)
            for side in [1,-1]:
                lateral=w*.5+(.92 if kind!='pedestrian' else -1.1)
                X,Z=x-sn*side*lateral,z+cs*side*lateral
                cell=(round(X/8),round(Z/8))
                if cell in occupied or not ok(X,Z,.76):continue
                occupied.add(cell)
                m['furniture'].append([round(X,2),round(Z,2),round(a,4),side,rand.randrange(7)])
                if kind=='pedestrian' or w<4 or rand.random()>.30:continue
                v=w*.5+1.24
                X,Z=x-sn*side*v+cs*6,z+cs*side*v+sn*6
                if all(ok(X+cs*n,Z+sn*n,1.4) for n in (-2,0,2)):
                    m['parked'].append([round(X,2),round(Z,2),round(math.atan2(-cs,-sn)+(math.pi if side<0 else 0),4)])


def walkers(m, water, tags):
    """Join surveyed footways, excluding private paths, water, trees and solid props."""
    bounds=box(WEST,SEAM,EAST,SOUTH_EDGE)
    obstacles=[Polygon(r[0],r[1:]).buffer(.29) for _,_,_,r,_ in m['buildings'] if max(p[1] for p in r[0])>SEAM-2]
    obstacles.extend(water)
    obstacles+=[Point(x,z).buffer(.44) for x,z,*_ in m['trees'] if z>=SEAM-2]
    obstacles+=[Point(x,z).buffer(.43) for x,z,*_ in m['furniture'] if z>=SEAM-2]
    obstacles+=[streets.bench_pose(q).buffer(.25) for q in m['furniture'] if q[1]>SEAM-5 and q[-1] in (1,3)]
    obstacles+=[streets.pad_pose(q).buffer(.2) for q in m['parked'] if q[1]>SEAM-5]
    obstacles+=[Point(-381.67,3190.78).buffer(10)]
    tree=STRtree(obstacles)
    tracks=defaultdict(list)
    for wid,k,w,path,_ in m['roads']:
        tr=tags[wid.split(':')[0]]
        if k not in ALLOWED or max(z for x,z in path)<SEAM:continue
        if tr.get('access') in ('private','no') or tr.get('foot')=='no':continue
        tracks[k=='pedestrian' and w>=6].extend(streets.pieces(LineString(path).intersection(bounds)))
    rng=random.Random(782)
    for broad,paths in tracks.items():
        for line in streets.pieces(linemerge(paths)):
            for s in ([-2.4,2.4] if broad else [0]):
                walk=line.offset_curve(s) if s else line
                for i in sorted(tree.query(walk,predicate='intersects')):
                    walk=walk.difference(tree.geometries[i])
                    if walk.is_empty:break
                for p in streets.pieces(walk):
                    if p.length < 16:continue
                    coords=[[round(x,3),round(z,3)] for x,z in p.simplify(.08).coords]
                    m['walks'].append([coords,round(rng.uniform(.95,1.52),3),rng.randint(15,26),round(rng.uniform(0,13),3)])


def compile_map(core,m,area,surfaces):
    nodes,tags,refs=streets.read_tags(area,m)
    m['crossings'],paths=streets.crossings(m['roads'],nodes,tags,refs)
    mask,owners,pads,water=streets.masks(m,surfaces)
    streets.markings(m,tags,mask,owners,paths)
    tracks=streets.road_lanes(m,tags,water)
    def pathkey(t):return tuple(map(tuple,t[0]))
    kept={pathkey(t) for t in tracks}
    # Keep original per-lane phases and speeds wherever the path hasn't changed.
    previous={pathkey(t):t for t in core['cars'] if pathkey(t) in kept}
    m['cars']=list(previous.values())+[t for t in tracks if pathkey(t) not in previous]
    print('Unchanged traffic paths',len(previous),'of',len(core['cars']))
    m['locks']=streets.reservations(m)
    street_props(m)
    streets.decor(m,mask,pads,water,paths)
    walkers(m,water,tags)
    m['streetSchema']=1


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('core',type=Path,help='Yerevan 2.6 public/kentron.json')
    p.add_argument('pbf',type=Path)
    p.add_argument('north',type=Path)
    p.add_argument('south',type=Path)
    p.add_argument('work',type=Path,help='External directory containing matching expanded area.osm and input.json')
    p.add_argument('--out',type=Path,default=Path('public/kentron.json'))
    args=p.parse_args()
    for file,digest in [(args.core,BASE),(args.pbf,PBF),(args.north,NORTH),(args.south,SOUTH)]:
        assert sha256(file.read_bytes()).hexdigest()==digest, file
    meta=LOAD(args.work/'input.json')
    assert meta['timestamp']==STAMP and meta['sha256']==PBF
    geo=args.work/'all.geojson'
    if not geo.exists():south_extract.extract(args.pbf,geo)
    src=LOAD(geo)
    assert tuple(src['bbox'])==south_extract.bbox
    old=LOAD(args.core)
    m,extras=append_map(old,src,args.north,args.south)
    save(args.work/'projected.json',m)
    save(args.work/'surfaces.json',extras)
    compile_map(old,m,args.work/'area.osm',extras)
    print('Layer counts:',{k:len(q) for k,q in m.items() if isinstance(q,list)})
    save(args.out,m)

if __name__=='__main__':main()

