"""Discover Yerevan's full admin boundary and its constituent districts from the pinned Geofabrik extract."""
import osmium as o, json, math, hashlib
from pathlib import Path
from shapely import from_geojson, union_all, box
from shapely.geometry import mapping
from shapely.affinity import affine_transform

PBF='27358b5a8907a6348af781ef67874ad26c9867cf7dfb85b0b422eab5b6dbd01e'
CITY=364087
LON,LAT,MX,MZ=44.514,40.184,85167,111040
SIZE=800

def project(g):
    return affine_transform(g,[MX,0,0,-MZ,-LON*MX,LAT*MZ])

def boundaries(pbf,out):
    assert hashlib.sha256(pbf.read_bytes()).hexdigest()==PBF
    for r in o.FileProcessor(str(pbf),o.osm.RELATION):
        if r.id==CITY:
            ids={m.ref for m in r.members if m.role=='subarea' and m.type=='r'}
            break
    assert len(ids)==12
    geo=o.geom.GeoJSONFactory()
    feats={}
    for a in (o.FileProcessor(str(pbf)).with_locations('flex_mem').with_areas().with_filter(o.filter.KeyFilter('admin_level'))):
        if not a.is_area() or a.from_way() or a.orig_id() not in ids|{CITY}:continue
        g=project(from_geojson(geo.create_multipolygon(a)))
        assert g.is_valid
        feats[a.orig_id()]=dict(id='r'+str(a.orig_id()),name=a.tags['name:ru'],hy=a.tags['name'],geometry=mapping(g))
        print(a.orig_id(),a.tags['name:ru'],len(g.geoms),g.area/1e6,g.bounds)
        if a.orig_id()==CITY:city=g
    assert set(feats)==ids|{CITY}
    from shapely.geometry import shape
    union=union_all([shape(feats[i]['geometry']) for i in ids])
    print('Boundary XOR sq m',city.symmetric_difference(union).area)
    bounds=[(math.floor if i<2 else math.ceil)(x/SIZE)*SIZE for i,x in enumerate(city.bounds)]
    print('Grid',bounds)
    for i in [0,2]:
        lng,lat=LON+bounds[i]/MX,LAT-bounds[i+1]/MZ
        print('z12 tile corners', (180+lng)/360*4096,(1-math.asinh(math.tan(math.radians(lat)))/math.pi)*2048)
    out.write_text(json.dumps([feats[CITY]]+[feats[i] for i in sorted(ids)],ensure_ascii=False,separators=(',',':')),encoding='utf8')

if __name__=='__main__':
    import sys
    boundaries(*map(Path,sys.argv[1:]))

