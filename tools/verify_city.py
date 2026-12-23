"""Independent audit of unpacked Yerevan city assets (no network needed).
From project root: python -B tools/verify_city.py public public/city
"""
import gzip, hashlib, json, math, sys, heapq
from pathlib import Path
from collections import defaultdict,Counter
from shapely import STRtree,Point,LineString,Polygon,box,union_all
from shapely.ops import nearest_points
from streets import frame,pad_pose,bench_pose,masks

def unpack(p):return json.loads(gzip.decompress(p.read_bytes()))

def check(public,city):
    origin=json.loads((public/'kentron.json').read_text())
    index=json.loads((city/'index.json').read_text())
    expected=json.loads(Path(__file__).with_name('city_manifest.json').read_text())
    assert {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in city.iterdir() if p.is_file()}==expected
    assert index['tile']==800 and index['relation']=='r364087' and len(index['tiles'])==440
    assert len(index['districts'])==12 and index['directory']
    assert index['origin']==origin['origin'] and index['scale']==origin['scale']
    assert index['timestamp']==origin['timestamp']=='2026-12-11T21:21:20Z'
    cityshape=union_all([Polygon(g[0],g[1:]) for g in index['polygons']])
    assert cityshape.is_valid and len(cityshape.geoms)==2
    assert abs(cityshape.area/1e6-index['stats']['area'])<.001
    print('1. Exact digests:',len(expected),'files; city polygons:',len(cityshape.geoms))
    keys=set(map(tuple,index['tiles']))
    tiles,ways,houses,tracks,walks,cross,flags={},{},{},{},{},{},{}
    props,parked,trees,marks=[],[],[],set()
    heights={}
    for i,j in sorted(keys):
        t=unpack(city/f'{i}_{j}.json.gz')
        assert (t['x0'],t['z0'],t['tile'],t['cols'],t['rows'])==(i*800,j*800,400,2,2)
        assert t['timestamp']==index['timestamp'] and t['streetSchema']==1
        d=t['dem']
        h=d['heights']
        assert (d['columns'],d['rows'],d['step'],len(h))==(41,41,20,1681)
        assert 800<min(h) and max(h)<1700
        heights[i,j]=h
        for name in ('furniture','trees','parked'):
            assert all(math.floor(x/800)==i and math.floor(z/800)==j for x,z,*_ in t[name])
        props.extend(t['furniture']);parked.extend(t['parked']);trees.extend(t['trees'])
        marks.update(map(tuple,t['edges']))
        q=set(t['quiet'])
        assert all(0<=k<len(t['roads']) for k in q)
        for n,r in enumerate(t['roads']):
            assert len(r[3])>=2 and r[2]>0
            assert ways.setdefault(r[0],r)==r
            assert flags.setdefault(r[0],n in q)==(n in q)
        for b in t['buildings']:
            assert len(b[3])>0 and len(b[3][0])>=3
            assert houses.setdefault(b[0],b)==b
        for c in t['crossings']:
            line=t['roads'][c[7]]
            assert line[2]==c[3] and LineString(line[3]).distance(Point(c[0],c[1]))<.011
            globalmark=c[:7]+[line[0]]+c[8:]
            assert cross.setdefault(c[-1],globalmark)==globalmark
        assert len(t['cars'])==len(t['locks'])
        for lane,locks in zip(t['cars'],t['locks']):
            key=(tuple(lane[0][0]),tuple(lane[0][-1]),lane[3])
            assert tracks.setdefault(key,(lane,locks))==(lane,locks)
            assert all(l[0]>=10000 and l[1]<l[2] for l in locks)
        for lane in t['walks']:
            key=(tuple(lane[0][0]),tuple(lane[0][-1]),lane[3])
            assert walks.setdefault(key,lane)==lane
        tiles[i,j]=({r[0] for r in t['roads']},{b[0] for b in t['buildings']})
    pairs=0;common=0
    d=origin['dem']
    for (i,j),h in heights.items():
        if (i+1,j) in heights:
            assert h[40::41]==heights[i+1,j][0::41]
            pairs+=1
        if (i,j+1) in heights:
            assert h[-41:]==heights[i,j+1][:41]
            pairs+=1
        if not (-2<=i<=1 and -3<=j<=4):continue
        for n,v in enumerate(h):
            x,z=i*40+n%41+60,j*40+n//41+80
            if 0<=x<d['columns'] and 0<=z<d['rows']:
                assert v==d['heights'][z*d['columns']+x]
                common+=1
    print('2. Continuous terrain:',pairs,'matched edges (',pairs*41,'values),',common,'exact core overlaps')
    for k,r in ways.items():
        for (x,z),(a,b) in zip(r[3],r[3][1:]):
            n=max(1,math.ceil(math.hypot(a-x,b-z)/11))
            for t in range(n):
                mid=(t+.5)/n
                key=(math.floor((x+(a-x)*mid)/800),math.floor((z+(b-z)*mid)/800))
                assert key in tiles and k in tiles[key][0],(key,k)
    for k,b in houses.items():
        for x,z in b[3][0]:
            key=math.floor(x/800),math.floor(z/800)
            if key in tiles:assert k in tiles[key][1]
    legacyways=defaultdict(set)
    for wid,kind,width,line,label in origin['roads']:
        assert wid not in ways
        legacyways[wid.split(':')[0]].update([tuple(line[0]),tuple(line[-1])])
    joins=0
    for wid,kind,width,line,label in ways.values():
        if ':ext' in wid:
            assert {tuple(line[0]),tuple(line[-1])}&legacyways[wid.split(':')[0]],wid
            joins+=1
    assert joins>=12
    assert not set(houses).intersection(b[0] for b in origin['buildings'])
    assert not set(cross).intersection(b[-1] for b in origin['crossings'])
    print('3. Every drawn road segment belongs to its sector;',joins,'explicit connections to clipped core lines')
    counts={'roads':len(ways),'buildings':len(houses),'trees':len(trees),'furniture':len(props),
            'parked':len(parked),'edges':len(marks),'crossings':len(cross),'cars':len(tracks),'walks':len(walks)}
    for name,n in counts.items():
        assert n+len(origin[name])==index['stats'][name],(name,n,index['stats'][name]-len(origin[name]))
        assert n+len(origin[name])-len(index['omit'].get(name,[]))==index['active'][name]
    print('4. Deduplicated extension:',counts)
    allroads=list(ways.values())+origin['roads']
    allhouses=list(houses.values())+origin['buildings']
    allways={r[0]:r for r in allroads}
    assert all(allways[r[0]]==r for r in unpack(city/'overview.json.gz'))
    geo=STRtree([Polygon(b[3][0],b[3][1:]).buffer(0) for b in allhouses])
    neighbors=defaultdict(list)
    for name,kind,w,coords,label in allroads:
        for a,b in zip(map(tuple,coords),map(tuple,coords[1:])):
            length=math.dist(a,b)
            neighbors[a].append((length,b))
            neighbors[b].append((length,a))
    targets={}
    for d in index['districts']:
        p=Point(d['x'],d['z'])
        assert cityshape.covers(p)
        r=allways[d['way']]
        assert r[-1]==d['road'] and LineString(r[3]).distance(p)<.01
        assert not len(geo.query(p,predicate='dwithin',distance=5.99))
        targets[d['name']]=min(map(tuple,r[3]),key=lambda v:math.dist(v,(p.x,p.y)))
    start=targets['Кентрон']
    heap=[(0,start)];seen={}
    while heap:
        dist,a=heapq.heappop(heap)
        if a in seen:continue
        seen[a]=dist
        for w,b in neighbors[a]:
            if b not in seen:heapq.heappush(heap,(dist+w,b))
    print('5. Network connection to each district, shared-coordinate graph, metres:',{k:round(seen[v]) for k,v in targets.items()})
    old=unpack(public/'places.json.gz')
    ext=unpack(city/'places.json.gz')
    signs=unpack(city/'frontages.json.gz')
    ids={p[0] for p in ext['places']}
    assert not ids.intersection(p[0] for p in old['places'])
    assert len(ids)==len(ext['places'])==3678
    mounted=set()
    for bid,entries in signs['houses'].items():
        assert bid in houses
        for j,k,blade,sets in entries:
            assert 0<=j<len(houses[bid][3][0])
            for names in sets:
                assert set(names)<=ids and not set(names)&mounted
                mounted.update(names)
    assert len(mounted)==3036
    print('6. Additional OSM places',len(ids),'mounted',len(mounted),'on',len(signs['houses']),'distinct new hosts')
    omit=index['omit']
    for k,values in omit.items():
        assert values==sorted(set(values)) and all(0<=n<len(origin[k]) for n in values)
    def survivors(k):
        return [v for i,v in enumerate(origin[k]) if i not in omit.get(k,[])]
    props+=survivors('furniture');parked+=survivors('parked')
    marks.update(map(tuple,survivors('edges')))
    q={'roads':allroads}
    mask,_,pads,_=masks(q,[])
    crossings=[frame(x,z,a,b+.54,w+3.2,s) for x,z,a,w,b,s,*_ in list(cross.values())+origin['crossings']]
    obs=STRtree(mask+pads+crossings)
    lamps=[Point(r[0],r[1]) for r in props];benches=[bench_pose(r) for r in props if r[4] in (1,3)]
    parking=[pad_pose(r) for r in parked]
    for name,objects,margin in [('lamps',lamps,.19),('benches',benches,.23),('parking',parking,.01)]:
        hits=obs.query(objects,predicate='dwithin',distance=margin)
        assert hits.size==0,(name,hits.shape[1])
    strokes=[LineString([(x*.01,z*.01),(u*.01,v*.01)]) for x,z,u,v,_ in marks]
    assert not STRtree(crossings).query(strokes,predicate='dwithin',distance=.10).size
    print('7. Clear of rendered roads and marked crossings:',len(lamps),'lamps,',len(benches),'benches,',len(parking),'parking; clear of paint:',len(strokes),'strokes')
    trim=index['trimCars']
    assert len(trim)==6 and len(omit['cars'])==4
    moving=[LineString(track[0]) for track,locks in tracks.values()]
    for i,track in enumerate(origin['cars']):
        if i in omit['cars']:continue
        path=LineString(trim.get(str(i),track[0]))
        if str(i) in trim:
            assert not origin['locks'][i]
            assert path.length>=49
            assert LineString(track[0]).buffer(.002).covers(path)
        moving.append(path)
    assert not STRtree(moving).query(parking,predicate='dwithin',distance=1.54).size
    print('8. Directed tracks',len(moving),'; no parking overlap; retained trimmed routes',len(trim))

if __name__=='__main__':check(*map(Path,sys.argv[1:]))

