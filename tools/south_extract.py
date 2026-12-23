"""Optional offline cache refresh. No network calls. Requires a Geofabrik Armenia PBF."""
from pathlib import Path
import argparse, json, collections
import osmium as osm
from shapely.geometry import shape, box, mapping
from shapely import make_valid

# Wider than the displayed 2.4 x 5.2 km area to retain intact building footprints.
bbox = (44.4985, 40.1505, 44.5295, 40.1995)
frame = box(*bbox)
keys = ['highway', 'building', 'building:part', 'water', 'waterway','natural', 'leisure',
        'landuse','place','amenity', 'tourism','man_made','area:highway','barrier','railway']
extras = ['name', 'name:en', 'name:ru','building:levels','building:colour','building:material','height',
          'min_height','roof:shape','lanes','surface','width','bridge','tunnel','layer','area','sidewalk','oneway',
          'historic','tree:row','leaf_type','footway','crossing','service','indoor','level']
def keep(tags,mode):
    if mode=='area':
        return (tags.get('building') not in ('no',None) or tags.get('building:part') not in ('no',None)
             or tags.get('natural') in ('water','wood','scrub','grassland')
             or tags.get('landuse') in ('grass','forest','village_green','flowerbed','meadow','recreation_ground')
             or tags.get('amenity') in ('fountain','parking')
             or tags.get('leisure') in ('park','garden','playground','pitch','recreation_ground','swimming_pool')
             or tags.get('place')=='square' or tags.get('area:highway')
             or tags.get('highway') in ('pedestrian','footway') and tags.get('area')=='yes')
    if mode=='line':
        return (tags.get('highway') not in (None,'proposed','construction','corridor','motorway_junction') and tags.get('area')!='yes'
                or tags.get('natural')=='tree_row' or tags.get('waterway') in ('canal','river','stream'))
    return (tags.get('natural')=='tree' or tags.get('amenity') in ('drinking_water','fountain')
            or tags.get('highway')=='crossing' or tags.get('tourism') in ('artwork','museum','viewpoint') or tags.get('place')=='square')
def split(g):
    if g.is_empty: return
    if g.geom_type in ('LineString','Polygon','Point'): yield g
    else:
        for c in g.geoms: yield from split(c)
def rounded(v):
    if isinstance(v,(list,tuple)): return [rounded(c) for c in v]
    else: return round(v,7)
def extract(pbf, dest):
    p= (osm.FileProcessor(str(pbf)).with_locations('flex_mem').with_areas()
        .with_filter(osm.filter.KeyFilter(*keys)))
    stamp=p.header.get('osmosis_replication_timestamp')
    engine = osm.geom.GeoJSONFactory()
    features=[]
    for obj in p:
        if obj.is_relation():continue
        area=obj.is_area()
        if area:
            try: start = next(iter(obj.outer_rings()))[0].location
            except (StopIteration, IndexError):continue
        elif obj.is_way():
            if len(obj.nodes)<2:continue
            start=obj.nodes[0].location
        else:start=obj.location
        if not start.valid() or not (bbox[0]-.012 < start.lon < bbox[2]+.012 and bbox[1]-.012 < start.lat < bbox[3]+.012): continue
        mode='area' if area else ('line' if obj.is_way() else 'point')
        tags={k:v for k,v in obj.tags if k in keys or k in extras}
        if not keep(tags,mode): continue
        if tags.get('indoor')=='yes' or (tags.get('tunnel') not in (None,'no') and mode=='line'): continue
        try:
            raw=engine.create_multipolygon(obj) if area else engine.create_linestring(obj) if obj.is_way() else engine.create_point(obj)
        except osm.InvalidLocationError: continue
        geometry = shape(json.loads(raw))
        if not frame.intersects(geometry): continue
        if not geometry.is_valid: geometry=make_valid(geometry)
        if not (tags.get('building') or tags.get('building:part')):
            geometry = frame.intersection(geometry)
        ident = (('w' if obj.from_way() else 'r')+str(obj.orig_id())) if area else ('w' if obj.is_way() else 'n')+str(obj.id)
        for i,g in enumerate(split(geometry)):
            if g.geom_type != {'area':'Polygon','line':'LineString','point':'Point'}[mode]:continue
            geom=mapping(g)
            geom['coordinates']=rounded(geom['coordinates'])
            features.append(dict(type='Feature',id=ident+(':'+str(i) if i else ''),properties=tags,geometry=geom))
    print('Snapshot',stamp,collections.Counter(f['geometry']['type'] for f in features))
    print('Buildings:',sum(bool(f['properties'].get('building')) for f in features))
    fc=dict(type='FeatureCollection',bbox=bbox,source='© OpenStreetMap contributors / Geofabrik',licence='ODbL 1.0',
            timestamp=stamp,features=features)
    dest.parent.mkdir(exist_ok=True,parents=True)
    dest.write_text(json.dumps(fc,ensure_ascii=False,separators=(',',':')),encoding='utf8')
if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('pbf',type=Path)
    ap.add_argument('--out',type=Path,default=Path('all.geojson'))
    a=ap.parse_args()
    extract(a.pbf,a.out)
