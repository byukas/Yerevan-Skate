"""Offline street fit for the Kentron + south map. No dependency at runtime.

python tools/streets.py /.../area.osm /.../1.4/public/data/surfaces.json
Run after kentron.py (base map) and local_overpass.py --step clip (same snapshot).
The output augments the local map. No private source files or author metadata.
"""
import argparse
import json
import math
import random
from collections import Counter, defaultdict
from itertools import combinations
from shapely.ops import nearest_points
from pathlib import Path
import xml.etree.ElementTree as xml
from shapely import LineString, Point, Polygon, STRtree

WALK = {'footway', 'pedestrian', 'steps', 'path', 'track', 'bus_stop'}
DRIVE = {'trunk', 'primary', 'secondary', 'tertiary', 'residential',
         'living_street', 'primary_link', 'secondary_link', 'trunk_link'}
SKIP = ('no', 'none', 'not_present', 'unmarked')
YES = ('yes', 'true', '1', '-1')
COS, SIN = math.cos, math.sin


def read_tags(area, data):
    wanted = {r[0].split(':')[0] for r in data['roads']}
    xx, zz = data['origin']
    sx, sz = data['scale']
    nodes, tags, refs = {}, {}, defaultdict(list)
    for _, obj in xml.iterparse(area, events=('end',)):
        if obj.tag not in ('node', 'way', 'relation'):
            continue
        if obj.tag == 'node':
            val = {q.get('k'): q.get('v') for q in obj.findall('tag')}
            # Include untagged nodes shared by a crossing footway and a street.
            nodes[int(obj.get('id'))] = (((float(obj.get('lon')) - xx) * sx,
                                           (zz - float(obj.get('lat'))) * sz), val)
        if obj.tag == 'way':
            key = 'w' + obj.get('id')
            if key in wanted:
                tags[key] = {q.get('k'): q.get('v') for q in obj.findall('tag')}
                for n in obj.findall('nd'):
                    refs[int(n.get('ref'))].append(key)
        obj.clear()
    # A clipped way can have more than one polyline in the existing map.
    assert wanted <= tags.keys(), 'area.osm must come from the matching map extract'
    return nodes, tags, refs


def tangent(line, s, span=1.25):
    a = line.interpolate(max(0, s - span))
    b = line.interpolate(min(line.length, s + span))
    return math.atan2(b.y - a.y, b.x - a.x)


def frame(x, z, theta, length, width, skew=0):
    u, v = COS(theta), SIN(theta)
    return Polygon([(x+u*(a+b*skew)-v*b, z+v*(a+b*skew)+u*b)
                    for a, b in [(-length/2, -width/2), (-length/2, width/2),
                                 (length/2, width/2), (length/2, -width/2)]])


def pieces(obj):
    if obj.is_empty:
        return
    if obj.geom_type == 'LineString':
        yield obj
    else:
        for g in getattr(obj, 'geoms', []):
            yield from pieces(g)


def mark_kind(node, crossing):
    explicit = {q.get('crossing:markings') for q in [node, crossing]}
    if explicit.intersection(SKIP):
        return None
    # An explicit markings tag is more specific than the old crossing=* tag.
    if 'zebra:bicolour' in explicit:
        return 2
    if 'zebra' in explicit or 'ladder' in explicit:
        return 3 if 'ladder' in explicit else 1
    if 'yes' in explicit:
        return 1
    legacy = {q.get('crossing') for q in [node, crossing]}
    if legacy.intersection({'unmarked', 'informal', 'no'}):
        return None
    return 1 if legacy.intersection({'zebra', 'marked'}) else None


def crossings(roads, nodes, tags, refs):
    by_id, marks, paths, skip = defaultdict(list), [], [], Counter()
    for i, (wid, kind, width, path, _) in enumerate(roads):
        by_id[wid.split(':')[0]].append((i, LineString(path), kind, width))
    for nid, ids in sorted(refs.items()):
        if nid not in nodes:
            continue
        xy, nd = nodes[nid]
        if nd.get('highway') != 'crossing' and not any(
                tags[k].get('footway') == 'crossing' or tags[k].get('cycleway') == 'crossing' for k in ids):
            continue
        pos = Point(xy)
        streets, feet = [], []
        for k in ids:
            for i, line, kind, width in by_id[k]:
                if line.distance(pos) > .65:
                    continue
                s = line.project(pos)
                if kind not in WALK:
                    streets.append((min(s, line.length-s), width, i, line, s))
                elif tags[k].get('footway') == 'crossing' or 'crossing:markings' in tags[k]:
                    feet.append((min(s, line.length-s), k, tangent(line, s)))
        if not streets:
            continue
        _, width, index, line, s = max(streets)
        point, angle = line.interpolate(s), tangent(line, s, 1.6)
        if not (-1200 < point.x < 1200 and -1600 < point.y < 3600):
            continue
        tr, skew = {}, 0.
        if feet:
            _, fid, a = max(feet)
            tr = tags[fid]
            if abs(SIN(a-angle)) > .68:
                skew = COS(a-angle)/SIN(a-angle)
        try:
            band = min(5.6, max(1.95, float(tr['width'])))
        except (ValueError, KeyError):
            band = 2.7 if width < 5 else 3.4
        x, z, a, k = round(point.x, 2), round(point.y, 2), round(angle, 5), round(skew, 4)
        # A curb break is also needed when no paint was surveyed.
        paths.append(frame(x, z, a, band+.54, width+3.2, k))
        style = mark_kind(nd, tr)
        if not style:
            skip['no explicit marking'] += 1
            continue
        if any((r[0]-x)**2 + (r[1]-z)**2 < 2.25 for r in marks):
            skip['duplicate'] += 1
            continue
        marks.append([x, z, a, width, band, k, style, index, nid])
    print('Crossing nodes',len(paths),'painted',len(marks),skip,'styles',Counter(r[6] for r in marks))
    return marks, paths


def masks(data, extras):
    # Every rectangular strip including its rendered overhang. Round joint pads
    # conservatively cover the space between successive tangents at junctions.
    mask, owners, pads = [], [], []
    for i, (_, kind, w, coords, _) in enumerate(data['roads']):
        if kind in WALK:
            continue
        e = .076 + min(.94, w*.11)
        for (x,z),(a,b) in zip(coords,coords[1:]):
            d = math.hypot(a-x,b-z)
            if d < .06:
                continue
            mask.append(frame((x+a)/2,(z+b)/2,math.atan2(b-z,a-x),d+2*e,w))
            owners.append(i)
        pads.append(LineString(coords).buffer(w/2, quad_segs=5))
    water = []
    for kind, rings in extras:
        if kind in ('Вода','Асфальт'):
            v = Polygon(rings[0],rings[1:]).buffer(0)
            (water if kind == 'Вода' else pads).append(v)
    return mask, owners, pads, water


def markings(data, tags, mask, owners, paths):
    # Clip actual curb and lane lines to the complement of nearby lanes + crossings.
    # Keep flat numeric primitives so no polygon operations occur during a ride.
    banned = STRtree(mask+paths)
    strokes, silent = [], []
    for i, (key, kind, w, coords, _) in enumerate(data['roads']):
        tags_here = tags[key.split(':')[0]]
        if kind in WALK:
            if tags_here.get('footway') == 'crossing' or kind != 'pedestrian' and len(
                    banned.query(LineString(coords),predicate='intersects')):
                silent.append(i)
            continue
        if kind == 'service':
            continue
        profile = [(-w/2-.096,0),(w/2+.096,0)]
        lanes = tags_here.get('lanes','')
        if lanes.isdigit() and tags_here.get('lane_markings') != 'no' and 1 < int(lanes) <= 7:
            n = int(lanes)
            center = n//2 if tags_here.get('oneway') not in YES and n%2==0 else -1
            profile += [(w*(j/n-.5), 2 if j==center else 1) for j in range(1,n)]
        for (x,z),(a,b) in zip(coords,coords[1:]):
            length, angle = math.hypot(a-x,b-z), math.atan2(b-z,a-x)
            if length < .48:
                continue
            u,v = (a-x)/length, (b-z)/length
            for lateral, style in profile:
                cut = LineString([(x-v*lateral,z+u*lateral),(a-v*lateral,b+u*lateral)])
                for j in sorted(banned.query(cut,predicate='dwithin',distance=.15)):
                    if j < len(owners) and owners[j] == i:
                        continue
                    cut = cut.difference(banned.geometries[j].buffer(.16,quad_segs=2))
                    if cut.is_empty:
                        break
                for l in pieces(cut):
                    if l.length < (.74 if style==0 else 1.6):
                        continue
                    # Decimetres would introduce visible seams; use cm and milli-radians.
                    strokes.append([round(100*l.coords[0][0]),round(100*l.coords[0][1]),
                                    round(100*l.coords[-1][0]),round(100*l.coords[-1][1]),style])
    data['edges'], data['quiet'] = strokes, silent
    print('Clipped line segments (curb, dashed, divider)',Counter(q[-1] for q in strokes))


def road_lanes(data, tags, water):
    # One directed track per permitted flow. At a joint, pair the most
    # collinear ways, preferring same street over a turn into a side street.
    # A wide one-way is never mirrored as an opposing lane.
    edges, outgoing, incoming = [],defaultdict(list),defaultdict(list)
    for wi,(wid,kind,w,coords,name) in enumerate(data['roads']):
        tr=tags[wid.split(':')[0]]
        if kind not in DRIVE or w<2.75 or tr.get('access') in ('private','no') or tr.get('motor_vehicle')=='no':
            continue
        one=tr.get('oneway') in YES or tr.get('junction')=='roundabout'
        n=tr.get('lanes','')
        n=int(n) if n.isdigit() and int(n) else max(1,round(w/3.15))
        # +Z is south, so road-right is positive 2-D offset in this projection.
        offset=0. if (one and n%2) or w<5.5 else max(1.43,min(w/2-1.29, w/(2*n) if n%2==0 else w/n))
        if one and n>2 and n%2==0:
            offset=min(offset,w*.22)
        for rev in ([tr.get('oneway')=='-1'] if one or w<5.5 else [False,True]):
            path=coords[::-1] if rev else coords
            if len(path)<2 or LineString(path).length<.15:
                continue
            idx=len(edges)
            edges.append((wi,path,name,offset,kind))
            outgoing[tuple(path[0])].append(idx)
            incoming[tuple(path[-1])].append(idx)
    succ,prev={},{}
    for vertex in sorted(incoming):
        choices=[]
        for a in incoming[vertex]:
            line=LineString(edges[a][1])
            aa=tangent(line,line.length,4)
            for b in outgoing[vertex]:
                if edges[a][0]==edges[b][0]:
                    continue
                ab=tangent(LineString(edges[b][1]),0,4)
                dot=COS(ab-aa)
                if dot>.43:
                    choices.append((dot+.16*(edges[a][2]==edges[b][2] and bool(edges[a][2])),a,b))
        for _,a,b in sorted(choices,reverse=True):
            if a not in succ and b not in prev:
                succ[a]=b
                prev[b]=a
    # Exact clearance from facades and game fixtures in addition to traffic guidance.
    fixed=[Polygon(r[0],r[1:]).buffer(0) for _,_,_,r,_ in data['buildings']]
    fixed += [frame(85,-131,0,50,37)] + [frame(-78,z,0,2.65,5.1) for z in (598,623,649,667)]
    barriers=STRtree(fixed+water)
    used=set()
    rng=random.Random(247)
    tracks=[]
    for first in sorted(range(len(edges)),key=lambda j:(j in prev,j)):
        if first in used:
            continue
        i=first
        xy=[]
        prev_width=0
        kinds=[]
        while i is not None and i not in used:
            used.add(i)
            _,path,name,offset,kind=edges[i]
            kinds.append(kind)
            line=LineString(path)
            seg=line.offset_curve(offset,join_style='mitre',mitre_limit=1.3) if offset else line
            part=max(pieces(seg),key=lambda s:s.length,default=line)
            pts=list(part.coords)
            width=data['roads'][edges[i][0]][2]
            if xy:
                # A divided pair of one-way links becoming one two-way street
                # shares a map node, not a physical lane. Keep both travel
                # directions separated on the broad side through the fork.
                if prev_width<5.5<=width:
                    xy[-1]=pts[0]
                elif not width<5.5<=prev_width:
                    xy[-1]=((xy[-1][0]+pts[0][0])*.5,(xy[-1][1]+pts[0][1])*.5)
            prev_width=width
            xy.extend(pts[bool(xy):])
            i=succ.get(i)
        if len(xy)<2:
            continue
        lane=LineString(xy).simplify(.07)
        for j in sorted(barriers.query(lane,predicate='dwithin',distance=1.31)):
            lane=lane.difference(barriers.geometries[j].buffer(1.32,quad_segs=3))
        for run in pieces(lane):
            if run.length<49:
                continue
            local=all(k in ('residential','living_street') for k in kinds)
            speed=rng.uniform(4.0,5.4) if local else rng.uniform(5.9,8.6)
            coords=[[round(a,3),round(b,3)] for a,b in run.coords]
            tracks.append([coords,round(speed,3),rng.randint(36,54),round(rng.uniform(0,36),3)])
    print('Directed lane chains',len(tracks),'km',round(sum(LineString(v[0]).length for v in tracks)/1000,1))
    return tracks

def bench_pose(row):
    x,z,a,side,k=row
    # Same transform as Three: local z=-2.47 under RY(-angle-pi/2).
    return frame(x+COS(a)*2.47,z+SIN(a)*2.47,a,2.34,.73)


def pad_pose(row):
    x,z,a=row
    return frame(x,z,math.pi/2-a,4.6,2.28)



def reservations(data):
    """Group closely spaced crossings of several lanes into one keep-clear
    area. Without this, three independent yields can form a cycle around a
    tiny traffic island. Coordinates below are arc lengths on each track."""
    lines=[LineString(t[0]) for t in data['cars']]
    tree=STRtree(lines)
    nodes=[]
    for i,l in enumerate(lines):
        for j in sorted(tree.query(l,predicate='dwithin',distance=2.72)):
            if j<=i:
                continue
            ins=l.intersection(lines[j])
            if ins.is_empty:
                a,b=nearest_points(l,lines[j])
                # Shifted parallel lanes often stop just short of a terminating
                # T junction: reserve their actual bumper contact area as well.
                ins=Point((a.x+b.x)/2,(a.y+b.y)/2)
            # Long routes may meet again at the opposite end of town.
            # A single nearest-point query would miss the second fork.
            for owner,other in [(l,lines[j]),(lines[j],l)]:
                for h in (owner.coords[0],owner.coords[-1]):
                    end=Point(h)
                    if end.distance(other)<2.72 and end.distance(ins)>1:
                        a,b=nearest_points(end,other)
                        nodes.append((Point((a.x+b.x)/2,(a.y+b.y)/2),i,int(j)))
            for q in getattr(ins,'geoms',[ins]):
                if q.geom_type=='Point':
                    nodes.append((q,i,int(j)))
    keep=[[] for _ in lines]
    free=set(range(len(nodes)))
    zones=0
    while free:
        seed=min(free)
        free.remove(seed)
        wave=[seed]
        chain=defaultdict(list)
        links=set()
        while wave:
            q,i,j=nodes[wave.pop()]
            links.add((i,j))
            for k in [i,j]:
                chain[k].append(lines[k].project(q))
            for other in sorted(free):
                p,u,v=nodes[other]
                if (i==u or i==v or j==u or j==v) and math.hypot(p.x-q.x,p.y-q.y)<12.7:
                    free.remove(other)
                    wave.append(other)
        if len(chain)<3 or any(max(at)-min(at)>34 for at in chain.values()):
            continue
        # Parallel streams at an ordinary crossroads can flow together.
        # Explicit locks are for closed three-way priority cycles only.
        if not any((i,j) in links and (j,k) in links and (i,k) in links
                   for i,j,k in combinations(sorted(chain),3)):
            continue
        for k,at in sorted(chain.items()):
            end=max(at)+5.45
            if lines[k].length-end<4:
                end=lines[k].length+.05
            keep[k].append([zones,round(min(at)-6.72,2),round(end,2)])
        zones+=1
    print('Compound intersections with explicit keep-clear windows:',zones)
    return [sorted(w,key=lambda a:a[1]) for w in keep]


def swing_clear(body, moving):
    # Also clear the footprint swept by bumpers through changes in heading.
    for j in moving.query(body,predicate='dwithin',distance=2.72):
        line=moving.geometries[j]
        pos=line.project(body.centroid)
        for i in range(-13,14):
            k=max(0,min(line.length,pos+i*.48))
            h=line.interpolate(k)
            a=tangent(line,k,1.48)
            if body.intersects(frame(h.x,h.y,a,4.92,2.65)):
                return False
    return True


def decor(data, mask, pads, water, paths):
    banned=STRtree(mask+pads+paths)
    blocks=STRtree([Polygon(r[0],r[1:]).buffer(0) for _,_,_,r,_ in data['buildings']]+water)
    moving=STRtree([LineString(r[0]) for r in data['cars']])
    def hit(area,index,margin=.0):
        return bool(len(index.query(area,predicate='dwithin',distance=margin)))
    taken=defaultdict(list)
    def clear(x,z,geo,add=False):
        ix,iz=math.floor(x/8),math.floor(z/8)
        if add:
            taken[ix,iz].append(geo)
            return True
        return not any(geo.distance(p)<.15 for i in range(ix-1,ix+2)
                       for j in range(iz-1,iz+2) for p in taken[i,j])
    original=data['parked']
    data['parked']=[]
    for row in original:
        x,z,a=row
        body=pad_pose(row)
        if hit(body,banned,.04) or hit(body,blocks,.07) or hit(body,moving,1.54) or not swing_clear(body,moving) or not clear(x,z,body):
            continue
        data['parked'].append(row)
        clear(x,z,body,True)
    print('Fitted parking bays',len(data['parked']),'/',len(original))
    # The original bench and any chair legs must stay off the travelled surface,
    # drawn junction rectangles, paved pads and crosswalks including their ends.
    benches=[r for r in data['furniture'] if r[-1] in (1,3)]
    asphalt=STRtree(mask+pads)
    print('Bench footprints before',len(benches),'on asphalt',sum(hit(bench_pose(r),asphalt) for r in benches),'incl crossings',sum(hit(bench_pose(r),banned) for r in benches))
    walk=STRtree([LineString(p).buffer(.85) for _,k,w,p,_ in data['roads'] if k in ('steps','pedestrian')])
    # Avoid placing a seat into a tree while sliding it down the pavement.
    trees=STRtree([Point(x,z) for x,z,*_ in data['trees']])
    fitted=[]
    count=Counter()
    shifts=[(along,out) for along in (0.,-1.4,1.4,-3.,3.,-5.,5.,-7.,7.,-9.,9.)
            for out in (0.,.55,1.15,1.8)]
    shifts.sort(key=lambda p:abs(p[0])+1.25*p[1])
    def furniture_at(x,z,a,s,k):
        out=[frame(x,z,a,.41,.41)]
        def obj(d,l,w):
            return frame(x-COS(a)*d,z-SIN(a)*d,a,l,w)
        if k in (1,3):
            out.append(bench_pose([x,z,a,s,k]))
        elif k in (2,4):
            out.append(obj(1.57,.88,.71))
        else:
            out.append(obj(1.35,.52,.58))
        if k in (1,4):
            out.append(obj(2.48,1.84,.62))
        return out
    for x,z,a,s,k in data['furniture']:
        for along,out in shifts:
            X=round(x+COS(a)*along-SIN(a)*s*out,2)
            Z=round(z+SIN(a)*along+COS(a)*s*out,2)
            if (68<X<110 and -158<Z<-102 or -84<X<-72 and 575<Z<693 or
                    abs(X-(76-.085*Z))<7.4 and -20<Z<340 or
                    -666<Z<-506 and abs(X-(93+(-Z-509)*.0714))<2.5):
                continue
            parts=furniture_at(X,Z,a,s,k)
            if any(hit(b,banned,.26) or hit(b,blocks,.09) or hit(b,walk,.08) or
                   hit(b,trees,.23) or not clear(X,Z,b) for b in parts):
                continue
            row=[X,Z,a,s,k]
            fitted.append(row)
            for part in parts:
                clear(X,Z,part,True)
            count['original' if (X,Z)==(x,z) else 'moved']+=int(k in (1,3))
            break
        else:
            count['omitted']+=int(k in (1,3))
    data['furniture']=fitted
    after=[bench_pose(r) for r in fitted if r[-1] in (1,3)]
    print('Bench footprints after',len(after),count,'road/paint overlap',sum(hit(b,banned) for b in after))
    print('Lamp/prop groups',len(fitted))
    assert not any(hit(b,banned,.24) for b in after)


def bake(data,area,surfaces):
    assert data.get('streetSchema') is None, 'regenerate the base via kentron.py first'
    nodes,tags,refs=read_tags(area,data)
    data['crossings'],paths=crossings(data['roads'],nodes,tags,refs)
    mask,owners,pads,water=masks(data,surfaces)
    markings(data,tags,mask,owners,paths)
    data['cars']=road_lanes(data,tags,water)
    data['locks']=reservations(data)
    decor(data,mask,pads,water,paths)
    data['streetSchema']=1
    return data


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('area',type=Path)
    p.add_argument('surfaces',type=Path)
    p.add_argument('--base',type=Path,default=Path('public/kentron.json'))
    p.add_argument('--out',type=Path,default=Path('public/kentron.json'))
    args=p.parse_args()
    data=json.loads(args.base.read_text())
    if args.area.with_name('input.json').exists():
        assert json.loads(args.area.with_name('input.json').read_text())['timestamp']==data['timestamp']
    bake(data,args.area,json.loads(args.surfaces.read_text()))
    args.out.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))

