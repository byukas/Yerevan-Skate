"""Extract full intact ways/footprints once, in a 3-D scenery apron around Yerevan.
Use cached geometry deterministically; the trace-driving road list always comes from
actual OSM ways (never a procedural grid). Source metadata is not shipped.
"""
from pathlib import Path
import json, sys, osmium as osm
from collections import defaultdict,Counter
from zlib import crc32
from shapely import box, Point, LineString, Polygon, prepare, from_geojson, make_valid
from shapely.geometry import shape, mapping
from shapely.ops import substring
from city_bounds import MX,MZ,LON,LAT,project,SIZE,PBF
import south_project as old
from south_extract import split
import venues

CORE=box(-1200,-1600,1200,3600)
NAME_KEYS={'name','name:en','name:ru','name:hy'}
ADDR_KEYS={'addr:housenumber','addr:street','addr:place','addr:street:ru','addr:unit','addr:door','addr:flats'}
KIND_KEYS={'tourism','shop','amenity','office','craft','leisure'}
USE_KEYS={'access','disused','abandoned','demolished','construction','proposed','ruins','location','level','entrance'}
TAGS=NAME_KEYS|ADDR_KEYS|KIND_KEYS|USE_KEYS|{'building','type'}
ROAD_TAGS=NAME_KEYS|{'highway','width','access','foot','lanes','lane_markings','oneway','motor_vehicle','junction','footway','cycleway','crossing','crossing:markings','layer','tunnel','area','indoor','bridge'}
HOUSE_TAGS=TAGS|{'height','building:levels','layer','indoor','natural','water','place','area:highway','highway'}

def write(p,obj):
    p.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf8')

def read(p):
    return json.loads(p.read_text(encoding='utf8'))

def rings(p):
    return [v for v in (old.clean(r) for r in (p.exterior,*p.interiors)) if len(v)>2]

def extensions(g,olds):
    """All old way fragments are authoritative, including their cut endpoints.
    Only return omitted tails and externally clipped intermediate parts.
    """
    if not olds:
        if not CORE.covers(g):
            path=old.clean(g)
            if len(path)>=2:yield path+([path[0]] if g.is_closed else [])
        return
    if CORE.covers(g):return
    intervals=[]
    for row in olds:
        a,b=Point(row[3][0]),Point(row[3][-1])
        if a.distance(g)>.018 or b.distance(g)>.018:continue
        lo,hi=sorted([g.project(a),g.project(b)])
        if lo==hi and LineString(row[3]).length>g.length-.02:return
        if lo==hi:continue
        intervals.append((lo,hi,row[3][0] if g.project(a)<g.project(b) else row[3][-1],
                          row[3][-1] if g.project(a)<g.project(b) else row[3][0]))
    if not intervals:
        return
    last=0
    prev=None
    for lo,hi,start,end in sorted(intervals)+[(g.length,g.length,None,None)]:
        if lo>last+.04:
            section=substring(g,last,lo)
            if not CORE.covers(section):
                path=old.clean(section)
                if len(path)>=2:
                    if prev is not None:path[0]=prev
                    if start is not None:path[-1]=start
                    yield path
        if hi>last:
            last=hi;prev=end

def extract(pbf,public,work):
    import hashlib
    assert hashlib.sha256(pbf.read_bytes()).hexdigest()==PBF
    core=read(public/'kentron.json')
    assert hashlib.sha256((public/'kentron.json').read_bytes()).hexdigest()=='b5b82f16bf74adc95792249611a6d1c97fb26105c1ae2a720ef26fbcb6a71796'
    city=shape(read(work/'bounds.json')[0]['geometry'])
    fringe=city.buffer(120,quad_segs=6)
    prepare(city);prepare(fringe);prepare(CORE)
    roads,buildings,trees,surfaces=[],[],[],[]
    oldroads=defaultdict(list)
    for r in core['roads']:oldroads[r[0].split(':')[0]].append(r)
    oldbuildings={r[0] for r in core['buildings']}
    oldtrees={tuple(t) for t in core['trees']}
    engine=osm.geom.GeoJSONFactory()
    nodes,tags,refs,poi={},{},{},{}
    keys={'highway','building','natural','water','entrance','addr:housenumber','area:highway','place'}|KIND_KEYS
    p=(osm.FileProcessor(str(pbf)).with_locations('flex_mem').with_areas().with_filter(osm.filter.KeyFilter(*keys)))
    assert p.header.get('osmosis_replication_timestamp')==core['timestamp']
    for obj in p:
        if obj.is_relation():continue
        if obj.is_area():
            try:loc=next(iter(obj.outer_rings()))[0].location
            except (StopIteration,IndexError):continue
        elif obj.is_way():
            if len(obj.nodes)<2:continue
            loc=obj.nodes[0].location
            if obj.is_closed() and obj.tags.get('building') and not obj.tags.get('highway'):continue
        else:loc=obj.location
        if not loc.valid():continue
        x=(loc.lon-LON)*MX;z=(LAT-loc.lat)*MZ
        # Fast prefilter, generous for outlying starts of long roads.
        pad=10 if obj.is_node() else (3000 if obj.is_area() else 24000)
        if not -13600-pad<x<9600+pad or not -7200-pad<z<13600+pad:continue
        if obj.is_node():
            if not fringe.intersects(Point(x,z)):continue
            t=dict(obj.tags)
            oid='n'+str(obj.id)
            if t.get('highway')=='crossing':
                nodes[obj.id]=[[x,z],{k:v for k,v in t.items() if k in ROAD_TAGS}]
            if t.get('natural')=='tree' and t.get('indoor')!='yes' and not str(t.get('layer','')).startswith('-'):
                seed=crc32(oid.encode())
                height=max(3,min(20,old.num(t.get('height'),5+(seed%57)/10)))
                row=[round(x,1),round(z,1),round(height,2),seed%127]
                if tuple(row) not in oldtrees and not CORE.covers(Point(x,z)):trees.append(row)
            if (t.get('entrance') or t.get('addr:housenumber') or (venues.classify(t) and venues.names(t))):
                poi[oid]=[{k:v for k,v in t.items() if k in TAGS},mapping(Point(x,z))]
        elif obj.is_way():
            if not obj.tags.get('highway'):
                if obj.is_closed():continue
                if not any(k in obj.tags for k in NAME_KEYS):continue
                t=dict(obj.tags)
                if not (venues.classify(t) and venues.names(t)):continue
                try:g=project(from_geojson(engine.create_linestring(obj)))
                except (osm.InvalidLocationError,RuntimeError):continue
                if fringe.intersects(g):poi['w'+str(obj.id)]=[{k:v for k,v in t.items() if k in TAGS},mapping(g)]
                continue
            oid='w'+str(obj.id)
            t={k:v for k,v in obj.tags if k in ROAD_TAGS}
            if t['highway'] in ('proposed','construction','corridor','motorway_junction','abandoned','razed','planned') or t.get('area')=='yes' or t.get('indoor')=='yes' or t.get('tunnel') not in (None,'no') or t.get('layer','').startswith('-'):continue
            try:raw=json.loads(engine.create_linestring(obj))
            except (osm.InvalidLocationError,RuntimeError):continue
            if not any(-13750<x<9750 and -7350<z<13750 for x,z in (((u-LON)*MX,(LAT-v)*MZ) for u,v in raw['coordinates'])):continue
            feat=next(old.features({'features':[dict(properties=t,id=oid,geometry=raw)]}),None)
            if not feat or not fringe.intersects(feat.g):continue
            tags[oid]=t
            tr=[]
            for n in obj.nodes:
                if t.get('footway')=='crossing' or t.get('cycleway')=='crossing':
                    nodes.setdefault(n.ref,[[ (n.lon-LON)*MX, (LAT-n.lat)*MZ ],{}])
                tr.append(n.ref)
            refs[oid]=tr
            kind,width=t['highway'],round(feat.width,1)
            if kind in ('ladder','via_ferrata'):kind,width='steps',.85
            if kind in ('cycleway','bridleway'):kind='path'
            label=next((v for k in ['name:ru','name:hy','name','name:en'] if (v:=venues.safe(t.get(k)))), '')
            extras=oldroads.get(oid,[])
            for n,path in enumerate(extensions(feat.g,extras)):
                if len(path)<2:continue
                # Clip only at the outer visual apron. Never split a way on a streaming grid seam.
                g=LineString(path)
                if not fringe.covers(g):
                    clipped=[v for v in split(g.intersection(fringe)) if v.geom_type=='LineString']
                else:clipped=[g]
                for j,line in enumerate(clipped):
                    coords=old.clean(line)
                    if len(coords)<2:continue
                    if line.is_closed:coords.append(coords[0])
                    ident=oid+(f':ext{n}' if extras else '')+(f':clip{j}' if j else '')
                    roads.append([ident,kind,width,coords,label])
        else:
            t={k:v for k,v in obj.tags if k in HOUSE_TAGS}
            house=t.get('building') not in ('no',None)
            surf=(t.get('amenity') in ('parking','fountain') or t.get('natural')=='water' or t.get('leisure')=='swimming_pool' or t.get('area:highway')=='yes')
            place=venues.classify(t) and venues.names(t)
            if not (house or surf or place):continue
            try:geo=from_geojson(engine.create_multipolygon(obj))
            except (osm.InvalidLocationError,RuntimeError):continue
            g=project(geo)
            if not fringe.intersects(g):continue
            if not g.is_valid:g=make_valid(g)
            oid=('w' if obj.from_way() else 'r')+str(obj.orig_id())
            if house or place:poi[oid]=[{k:v for k,v in t.items() if k in TAGS},mapping(g)]
            if t.get('layer','').startswith('-') or t.get('indoor')=='yes':continue
            if not (house or surf):continue
            for n,poly in enumerate(split(g)):
                if poly.geom_type!='Polygon' or poly.area<2:continue
                ident=oid+(':'+str(n) if n else '')
                if not fringe.intersects(poly):continue
                if house:
                    if ident in oldbuildings or CORE.covers(poly):continue
                    seed=crc32(ident.encode())
                    levels=old.num(t.get('building:levels'))
                    guess=3.8 if poly.area<57 else (6.7 if poly.area<170 else (11+seed%8 if poly.area<600 else 17+seed%7))
                    use=t['building']
                    if use in ('garages','garage','kiosk','roof','service','shed'):guess=3.6
                    if use in ('house','detached'):guess=5.8
                    if use in ('apartments','office'):guess=19+seed%6
                    h=min(110,max(2.8,old.num(t.get('height'),levels*3.25+1.1 if levels else guess)))
                    outline=rings(poly)
                    if outline and Polygon(outline[0]).area>1:buildings.append([ident,round(h,2),seed%10007,outline,use])
                elif surf:
                    outline=rings(poly)
                    if outline:surfaces.append(['Асфальт' if t.get('amenity')=='parking' or t.get('area:highway')=='yes' else 'Вода',outline])
    print('OSM extraction:',len(roads),'roads',len(buildings),'buildings',len(trees),'trees',len(surfaces),'surfaces',len(poi),'features for venue pass')
    print(Counter(r[1] for r in roads))
    assert len({r[0] for r in roads})==len(roads)
    assert len({r[0] for r in buildings})==len(buildings)
    print('Extensions',[(r[0],r[3][0],r[3][-1]) for r in roads if ':ext' in r[0]])
    print('Missing legacy tags',set(oldroads)-tags.keys())
    write(work/'geometry.json',dict(roads=roads,buildings=buildings,trees=trees))
    write(work/'tags.json',dict(nodes=nodes,tags=tags,refs=refs,surfaces=surfaces))
    write(work/'rawplaces.json',poi)

if __name__=='__main__':extract(*map(Path,sys.argv[1:]))

