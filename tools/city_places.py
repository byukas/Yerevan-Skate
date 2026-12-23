"""Compile the supplementary ODbL catalogue directly from Geofabrik PBF
shapes. Use the existing 2.7 categories, public-safety filters, unambiguous
address/footprint joins and bay scorer. Never replace or mutate the core files.
"""
from collections import Counter,defaultdict
from pathlib import Path
import gzip,json,math,sys
from shapely.geometry import shape
from shapely import prepare,Point
import venues
from venues import normal,anchor,names,safe,classify,dedup
from frontages import Frontages,pick,host_for,PUBLIC_DOORS,PRIORITY,OUTDOORS
from city_extract import read,write,CORE
from city_index import compress
from city_bounds import MX,MZ,LON,LAT,PBF

def compile_plan(city,catalog,source,legacy):
    # Reuse 2.7's strict host test and bay scorer, directly on the shapes
    # decoded from the PBF instead of round-tripping through an API payload.
    entrances=[g for oid,(tags,g) in source.items() if oid[0]=='n' and tags.get('entrance') in PUBLIC_DOORS
               and tags.get('access') not in ('private','no')]
    scene=Frontages(city,entrances)
    fallback = Counter()
    mounts = defaultdict(list)
    for row in catalog['places']:
        oid, px, pz, group, kind, _, _, _, _, street, _, via, ref = row
        tags,raw=source[oid]
        # Standalone outdoor attractions, named parks and mapped underground
        # malls are not tenants of arbitrary buildings directly above them.
        level = tags.get('level', '0')
        if kind in OUTDOORS or tags.get('location')=='underground':
            fallback['outdoor_or_underground'] += 1
            continue
        p = anchor(raw)
        if abs(p.x-px)>.055 or abs(p.y-pz)>.055:
            raise ValueError('Coordinates do not match source '+oid)
        candidates = [scene.ids[i] for i in scene.tree.query(p,predicate='covered_by')]
        bid = host_for(oid, via, ref, candidates)
        if not bid or bid in legacy:
            fallback['no_proven_host']+=1
            continue
        # Require the unrounded source footprint as well as the simplified
        # game polygon. Never infer a venue just from street or chain name.
        real = source.get(bid)
        if real is None or (bid != oid and not real[1].covers(p)):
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




def main(public,work,out):
    base=json.load(gzip.open(public/'places.json.gz'))
    raw=read(work/'rawplaces.json')
    source={oid:(t,shape(g)) for oid,(t,g) in raw.items()}
    del raw
    print('decoded',len(source),'source shapes',flush=True)
    ext=read(work/'geometry.json')
    core=read(public/'kentron.json')
    tags=read(work/'tags.json')['tags']
    dictionary=venues.street_dictionary([{'type':'way','tags':t} for t in tags.values()])
    feat=shape(read(work/'bounds.json')[0]['geometry'])
    prepare(feat)
    addresses=venues.Addresses([(oid,t,g) for oid,(t,g) in source.items()])
    legacy={r[0] for r in base['places']}
    names_at_edge=defaultdict(list)
    for a in base['places']:
        if min(a[1]+1200,1200-a[1],a[2]+1600,3600-a[2])<=26:
            for n in a[5:9]:
                if n:names_at_edge[a[3],normal(n)].append(a)
    rows=[]
    for oid,(t,g) in source.items():
        if oid in legacy:continue
        kind,title=classify(t),names(t)
        if not (kind and title):continue
        p=anchor(g)
        if CORE.covers(p) or not feat.covers(p):continue
        street,number,via,ref=addresses.resolve(t,g)
        if any(math.hypot(p.x-k[1],p.y-k[2])<=6 for n in title if n for k in names_at_edge[kind[0],normal(n)]):continue
        ar=safe(t.get('addr:street:ru')) if street and t.get('addr:street')==street else ''
        rows.append(dict(id=oid,x=round(p.x,1),z=round(p.y,1),category=kind[0],kind=kind[1],
                         names=title,street=street,ru=ar or dictionary.get(normal(street),''),num=number,source=via,ref=ref,g=g))
    good=dedup(rows)
    stats={'beforeDedup':len(rows),'count':len(good),
           'addresses':dict(sorted(Counter(o['source'] for o in good).items())),
           'groups':dict(sorted(Counter(o['category'] for o in good).items())),
           'objects':dict(sorted(Counter(o['id'][0] for o in good).items()))}
    print('catalog',stats,flush=True)
    assert len(good)>2000 and len(stats['groups'])==8
    streets=sorted({(v['street'],v['ru']) for v in good})
    st={s:i for i,s in enumerate(streets)}
    items=[[v['id'],v['x'],v['z'],v['category'],v['kind'],*v['names'],st[v['street'],v['ru']],
              v['num'],v['source'],v['ref']] for v in good]
    x,z,u,v=feat.bounds
    bbox=[round(t,9) for t in (LAT-v/MZ,LON+x/MX,LAT-z/MZ,LON+u/MX)]
    layer={k:base[k] for k in ('format','timestamp','credit','license','origin','scale','columns','streetColumns')}
    layer.update(dict(source='Geofabrik Armenia',generator='osmium / OSM PBF',base={'sha256':PBF},bbox=bbox,stats=stats,streets=streets,places=items))
    assert not legacy.intersection(r[0] for r in items)
    compress(out/'places.json.gz',layer)
    old={b[0] for b in core['buildings']}
    ext['buildings'].extend(core['buildings'])
    ext['roads'].extend(core['roads'])
    plan=compile_plan(ext,layer,source,old)
    print('storefronts',plan['stats'],flush=True)
    assert not old.intersection(plan['houses'])
    assert plan['stats']['names']>1000
    compress(out/'frontages.json.gz',plan)

if __name__=='__main__':main(*map(Path,sys.argv[1:]))

