"""Offline fitting for non-core Yerevan: roads, crossings and traffic.
Uses the 2.7 street functions. Crossing bounds follow the new map and groups
of intersecting lanes are shortlisted by shared track ID instead of all pairs.
"""
import math, random, sys
from pathlib import Path
from collections import defaultdict,Counter
from itertools import combinations
from shapely import LineString,Polygon,Point,STRtree
from shapely.ops import nearest_points,linemerge
from streets import WALK,DRIVE,YES,COS,SIN,pieces,frame,tangent,mark_kind,pad_pose,bench_pose
import streets
from city_extract import read,write,CORE

def crossings(roads, nodes, tags, refs):
    by_id, marks, paths, skip = defaultdict(list), [], [], Counter()
    near=defaultdict(list)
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
        if -1200 < point.x < 1200 and -1600 < point.y < 3600:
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
        cell=(math.floor(x/2),math.floor(z/2))
        if any((r[0]-x)**2 + (r[1]-z)**2 < 2.25 for dx in [-1,0,1] for dz in [-1,0,1] for r in near[cell[0]+dx,cell[1]+dz]):
            skip['duplicate'] += 1
            continue
        marks.append([x, z, a, width, band, k, style, index, nid])
        near[cell].append(marks[-1])
    print('Crossing nodes',len(paths),'painted',len(marks),skip,'styles',Counter(r[6] for r in marks))
    return marks, paths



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
    related=defaultdict(set)
    for h,(_,i,j) in enumerate(nodes):
        related[i].add(h);related[j].add(h)
    zones=0
    for seed in range(len(nodes)):
        if seed not in free:continue
        free.remove(seed)
        wave=[seed]
        chain=defaultdict(list)
        links=set()
        while wave:
            q,i,j=nodes[wave.pop()]
            links.add((i,j))
            for k in [i,j]:
                chain[k].append(lines[k].project(q))
            for other in sorted(free.intersection(related[i]|related[j])):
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
            keep[k].append([10000+zones,round(min(at)-6.72,2),round(end,2)])
        zones+=1
    print('Compound intersections with explicit keep-clear windows:',zones)
    return [sorted(w,key=lambda a:a[1]) for w in keep]



def roadfit(core,work):
    m=read(work/'geometry.json')
    tags=read(work/'tags.json')
    old=read(core/'kentron.json')
    nodes={int(k):v for k,v in tags['nodes'].items()}
    refs=defaultdict(list)
    for k,ns in tags['refs'].items():
        for n in ns:
            if n in nodes:refs[n].append(k)
    m['crossings'],paths=crossings(m['roads'],nodes,tags['tags'],refs)
    legacy={r[-1] for r in old['crossings']}
    m['crossings']=[r for r in m['crossings'] if r[-1] not in legacy]
    m['buildings']+=old['buildings']
    mask,owners,pads,water=streets.masks(m,tags['surfaces'])
    coremask,_,corepads,_=streets.masks(old,[])
    print('lanes mask',len(mask),'curbs check core',len(coremask),flush=True)
    streets.markings(m,tags['tags'],mask,owners,paths+coremask)
    m['cars']=streets.road_lanes(m,tags['tags'],water)
    m['locks']=reservations(m)
    write(work/'traffic.json',{k:m[k] for k in ['crossings','quiet','edges','cars','locks']})
    print('Traffic saved.',flush=True)

if __name__=='__main__':roadfit(*map(Path,sys.argv[1:]))

