"""Build a disposable local Overpass database using a public Geofabrik extract.
Keeps reference geometry just outside the frame; query itself uses exact game bbox.
Only an approved local source is read, no network. Intermediate files stay private.
"""
from pathlib import Path
import argparse
import gzip
import hashlib
import json
import subprocess
import osmium
from overpass import BBOX, QL, ROOT


def cut(pbf, dest):
    south, west, north, east = BBOX
    data = osmium.FileProcessor(str(pbf))
    stamp = data.header.get('osmosis_replication_timestamp')
    if not stamp:
        raise SystemExit('Source must include a replication timestamp')
    nodes, ways = set(), set()
    with osmium.BackReferenceWriter(str(dest), str(pbf), relation_depth=1) as out:
        for o in data:
            if o.is_node():
                v = o.location
                if v.valid() and west-.002 < v.lon < east+.002 and south-.002 < v.lat < north+.002:
                    nodes.add(o.id)
                    out.add_node(o)
            elif o.is_way():
                if any(n.ref in nodes for n in o.nodes):
                    ways.add(o.id)
                    out.add_way(o)
            elif o.is_relation() and o.tags.get('type') in ('multipolygon', 'boundary', 'site', 'building'):
                if any(m.type == 'w' and m.ref in ways or m.type == 'n' and m.ref in nodes for m in o.members):
                    out.add_relation(o)
    print(stamp, len(nodes), 'nodes,', len(ways), 'ways before reference completion')
    return stamp


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('pbf', type=Path, help='Geofabrik Armenia .osm.pbf')
    ap.add_argument('work', type=Path, help='fresh directory outside source tree')
    ap.add_argument('bin', type=Path, help='official Overpass API bin directory')
    ap.add_argument('--step', choices=['clip', 'index', 'query', 'all'], default='all')
    a = ap.parse_args()
    pbf, tmp, engine = a.pbf.resolve(), a.work.resolve(), a.bin.resolve()
    if tmp.is_relative_to(ROOT):
        raise SystemExit('Keep intermediate data outside the project')
    tmp.mkdir(exist_ok=True, mode=0o700)
    clip, db, meta, cache = tmp/'area.osm', tmp/'db', tmp/'input.json', tmp/'snapshot.json.gz'
    if a.step in ('clip', 'all'):
        stamp = cut(pbf, clip)
        meta.write_text(json.dumps({'source': 'https://download.geofabrik.de/asia/armenia.html',
            'timestamp': stamp, 'sha256': hashlib.sha256(pbf.read_bytes()).hexdigest()}))
    info = json.loads(meta.read_text())
    if a.step in ('index', 'all'):
        db.mkdir()
        with clip.open('rb') as f:
            subprocess.run([engine/'update_database', '--db-dir='+str(db), '--version='+info['timestamp']],
                           stdin=f, check=True)
    if a.step in ('query', 'all'):
        r = subprocess.run([engine/'osm3s_query', '--db-dir='+str(db)], input=QL.encode(),
                           stdout=subprocess.PIPE, check=True)
        doc = json.loads(r.stdout)
        if (doc.get('remark') or not doc.get('elements')
                or doc['osm3s']['timestamp_osm_base'] != info['timestamp']):
            raise SystemExit(doc.get('remark', 'No complete data for this timestamp'))
        with gzip.open(cache, 'xt', compresslevel=5, encoding='utf8') as out:
            json.dump({'source': 'local:osm3s_query', 'input': info, 'query': QL,
                       'response': doc}, out, ensure_ascii=False, separators=(',', ':'))
        print(doc['generator'], info['timestamp'], len(doc['elements']), 'OSM elements')


if __name__ == '__main__':
    main()
