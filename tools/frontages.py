"""Offline join of the two ODbL layers. No network / no nearest-shop transfer.
Usage: python tools/frontages.py /path/to/cached-overpass.json.gz
The OSM point proves the building; projecting to a suitable wall is a visual
approximation. No claim is made about exact doors, lettering or opening status.
"""
import argparse
import gzip
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from shapely import Point, LineString, Polygon, STRtree, make_valid
from venues import PUBLIC, anchor, geometry, identity, normal

PRIORITY = {'coffee': 0, 'food': 1, 'bar': 2, 'shop': 3, 'art': 4, 'stay': 5,
            'service': 6, 'work': 7}
SKIP = {'construction', 'roof', 'ruins', 'garage', 'garages', 'carport',
        'shed', 'gazebo', 'pergola', 'guardhouse', 'bridge', 'tent', 'greenhouse'}
OUTDOORS = {'Парк', 'Стадион', 'Достопримечательность'}
PUBLIC_DOORS = {'main', 'shop', 'yes'}

def faces(ring):
    # Match CityBuilder.house exactly, including orientation and 15 m shop bays.
    pairs = list(zip(ring, ring[1:] + [ring[0]]))
    reverse = sum(a[0]*b[1]-a[1]*b[0] for a, b in pairs) > 0
    for index, (a, b) in enumerate(pairs):
        if reverse:
            a, b = b, a
        dx, dz = b[0]-a[0], b[1]-a[1]
        length = math.hypot(dx, dz)
        if length < 3.6:
            continue
        count = max(1, math.floor(length/15 + .5))
        for k in range(count):
            t = (k+.5)/count
            yield index, k, a[0]+dx*t, a[1]+dz*t, dx/length, dz/length, length/count


def host_for(oid, via, ref, candidates):
    if oid in candidates:
        return oid
    if via == 'building':
        return ref if ref in candidates else None
    return candidates[0] if len(candidates) == 1 else None


def pick(slot, point, street, direct):
    j, k, x, z, u, v, w, paths, doors, blade = slot
    dx, dz = point.x - x, point.y - z
    along, back = dx*u + dz*v, dx*v - dz*u
    # Exclude sides facing away from the feature across a concave corner.
    if back < -.8:
        return None
    end = max(0, abs(along) - w*.5)
    d = math.hypot(end, back)
    if d > (60 if direct else 35):
        return None
    access = min(cost - (4.5 if street and name == street else 0)
                 for cost, name in paths)
    atdoor = min((abs(along-q) for q in doors), default=10)
    score = d*1.27 + end*.58 + abs(along)*.055 + access*.68 - (1.4 if atdoor < 3 else 0)
    return score, j, k, along


class Frontages:
    def __init__(self, city, entrances):
        self.city = city
        self.ids = [b[0] for b in city['buildings']]
        self.houses = {b[0]: b for b in city['buildings']}
        self.tree = STRtree([make_valid(Polygon(r[0], r[1:]))
                             for _, _, _, r, _ in city['buildings']])
        self.roads = [r for r in city['roads'] if len(r[3]) > 1 and
                      r[1] not in ('bus_stop', 'raceway', 'track')]
        self.paths = STRtree([LineString(r[3]) for r in self.roads])
        self.doors = STRtree(entrances)
        self.by_id = {}

    def clear(self, a, b):
        return not len(self.tree.query(LineString([a,b]), predicate='intersects'))

    def slots(self, bid):
        if bid in self.by_id:
            return self.by_id[bid]
        _, height, _, rings, use = self.houses[bid]
        bays = self.by_id[bid] = []
        if use in SKIP or bid == 'r1267677':  # Opera's custom double drum
            return bays
        for j, k, x, z, u, v, w in faces(rings[0]):
            # Wall tangent (u,v), outward normal (-v,u). Guarantee room for
            # a mounted plate. No advertising on hidden party walls or courtyards.
            def pos(t, d):
                return x+u*t-v*d, z+v*t+u*d
            if not self.clear(pos(-w*.47,.29), pos(w*.47,.29)):
                continue
            if not self.clear(pos(0,.035), pos(0,1.05)):
                continue
            center = Point(x,z)
            paths = []
            for i in self.paths.query(center, predicate='dwithin', distance=37):
                _, kind, width, _, name = self.roads[i]
                line = self.paths.geometries[i]
                px,pz = line.interpolate(line.project(center)).coords[0]
                dx,dz = px-x,pz-z
                gap = math.hypot(dx,dz)
                if gap < .4 or dz*u-dx*v < gap*.44:
                    continue
                cost = min(7.5, max(0, gap-width*.5)*.26)
                cost += 2*abs(dx*u+dz*v)/gap
                if kind in ('steps','footway','path'):
                    cost += 2
                if name:
                    cost -= 1.4
                if self.clear(pos(0,.06),(px,pz)):
                    paths.append((cost, normal(name)))
            if not paths:
                continue
            doors = []
            for i in self.doors.query(center,predicate='dwithin', distance=w*.5+.2):
                door = self.doors.geometries[i]
                ax,az = door.x-x,door.y-z
                if abs(ax*v-az*u) < .24:
                    doors.append(ax*u+az*v)
            blade = height>6.65 and w>7 and self.clear(pos(-w*.39,.08),pos(-w*.39,3.2))
            bays.append((j,k,x,z,u,v,w,paths,doors,blade))
        return bays


def compile_plan(city, catalog, doc):
    if (doc['osm3s']['timestamp_osm_base'] != catalog['timestamp']
            or city['origin'] != catalog['origin'] or city['scale'] != catalog['scale']):
        raise ValueError('Different epoch or projection: rebuild matching snapshots first')
    source = {identity(o):o for o in doc['elements']}
    entrances = [geometry(o) for o in doc['elements'] if o['type']=='node'
                 and o.get('tags',{}).get('entrance') in PUBLIC_DOORS
                 and o['tags'].get('access') not in ('private','no')]
    scene = Frontages(city, entrances)
    fallback = Counter()
    mounts = defaultdict(list)
    for row in catalog['places']:
        oid, px, pz, group, kind, _, _, _, _, street, _, via, ref = row
        raw = source[oid]
        tags = raw['tags']
        # Standalone outdoor attractions, named parks and mapped underground
        # malls are not tenants of arbitrary buildings directly above them.
        level = tags.get('level', '0')
        if kind in OUTDOORS or tags.get('location')=='underground':
            fallback['outdoor_or_underground'] += 1
            continue
        p = anchor(geometry(raw))
        if abs(p.x-px)>.055 or abs(p.y-pz)>.055:
            raise ValueError('Coordinates do not match source '+oid)
        candidates = [scene.ids[i] for i in scene.tree.query(p,predicate='covered_by')]
        bid = host_for(oid, via, ref, candidates)
        if not bid:
            fallback['no_proven_host']+=1
            continue
        # Require the unrounded source footprint as well as the simplified
        # game polygon. Never infer a venue just from street or chain name.
        real = source.get(bid)
        if real is None or (bid != oid and not geometry(real).covers(p)):
            fallback['unconfirmed_outline']+=1
            continue
        street_name = normal(catalog['streets'][street][1])
        bays = scene.slots(bid)
        best = min((fit for bay in bays if
                    (fit := pick(bay,p,street_name,oid == bid)) is not None), default=None)
        if not best:
            fallback['no_exposed_front']+=1
            continue
        _, j, k, along = best
        bay = next(q for q in bays if q[0]==j and q[1]==k)
        secondary = int('0' not in level.replace(',', ';').split(';') or group=='work')
        mounts[(bid,j,k,bay[6],int(bay[-1]))].append(
            (along, secondary*10 + PRIORITY[group], oid))
    byhouse = defaultdict(list)
    names = set()
    blade_count = 0
    for (bid,j,k,width,blade), entries in sorted(mounts.items()):
        entries.sort()
        count = min(len(entries), max(1,min(3,int(width/5.0))))
        # Separate neighbouring shops. Additional tenants share a rotating
        # plate in the same bay, never one arbitrarily borrowed elsewhere.
        sets = []
        for n in range(count):
            tenants = entries[n*len(entries)//count:(n+1)*len(entries)//count]
            order = [t[2] for t in sorted(tenants,key=lambda t:(t[1],t[0]))]
            assert not names.intersection(order)
            names.update(order)
            sets.append(order)
        blade = int(blade and min(t[1] for t in entries)<10)
        blade_count += blade
        byhouse[bid].append([j,k,blade,sets])
    counts = Counter(len(s) for a in byhouse.values() for *_,g in a for s in g)
    stats = dict(names=len(names), buildings=len(byhouse), bays=len(mounts),
                 plates=sum(counts.values()), fixed=counts[1], blades=blade_count,
                 mapOnly=sum(fallback.values()), reasons=dict(fallback))
    assert stats['names']+stats['mapOnly']==len(catalog['places'])
    return dict(format=1,timestamp=catalog['timestamp'],credit=catalog['credit'],
                license=catalog['license'],stats=stats,
                layout='OSM building -> [exterior edge, panel, blade, [[POI IDs per plate]]]',
                houses=dict(byhouse))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache',type=Path)
    cache=json.load(gzip.open(parser.parse_args().cache))
    catalog=json.load(gzip.open(PUBLIC/'places.json.gz'))
    plan=compile_plan(json.loads((PUBLIC/'kentron.json').read_text()), catalog, cache['response'])
    print(plan['stats'])
    if plan['stats']['names']<1500:
        raise SystemExit('Unexpectedly sparse sign coverage: inspect the join first.')
    (PUBLIC/'frontages.json.gz').write_bytes(gzip.compress(
        json.dumps(plan,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
