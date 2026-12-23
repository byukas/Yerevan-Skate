"""One-shot offline Overpass fetch for the Kentron snapshot. No browser requests."""
import argparse
import gzip
import json
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public'
ATLAS = json.loads((PUBLIC / 'kentron.json').read_text(encoding='utf8'))
LON, LAT = ATLAS['origin']
SX, SZ = ATLAS['scale']
X, Z = ATLAS['x0'], ATLAS['z0']
E, S = X + ATLAS['cols'] * ATLAS['tile'], Z + ATLAS['rows'] * ATLAS['tile']
BBOX = [round(x, 9) for x in (LAT - S/SZ, LON + X/SX, LAT - Z/SZ, LON + E/SX)]
QL = '[out:json][timeout:90][bbox:' + ','.join(map(str, BBOX)) + '''];
(
 nwr[amenity~"^(cafe|ice_cream|restaurant|fast_food|food_court|bar|pub|biergarten|nightclub|cinema|theatre|arts_centre|library|music_venue|bank|bureau_de_change|pharmacy|post_office|car_rental|community_centre|marketplace)$"];
 nwr[shop];
 nwr[office];
 nwr[craft];
 nwr[tourism~"^(hotel|hostel|motel|museum|gallery|attraction|information|guest_house|apartment)$"];
 nwr[leisure~"^(fitness_centre|sports_centre|bowling_alley|dance|amusement_arcade|escape_game|park|stadium|swimming_pool)$"];
 nwr["addr:housenumber"];
 way[highway][name]["name:ru"];
 way[building];
 rel[building][type=multipolygon];
);
out body geom qt;'''
ENDPOINTS = ['https://overpass.private.coffee/api/interpreter',
             'https://overpass-api.de/api/interpreter',
             'https://maps.vk.com/osm/tools/overpass/api/interpreter']


def fetch(url, path):
    if path.resolve().is_relative_to(ROOT):
        raise SystemExit("Keep raw data outside the project")
    if path.exists():
        raise SystemExit(f'{path} exists. Reuse it with venues.py or choose a fresh file.')
    req = urllib.request.Request(url + '?' + urllib.parse.urlencode({'data': QL}), headers={
        'User-Agent': 'YerevanAfterDark-Snapshot/2.2 (+https://yerevan-skate-atlas-ax73.equalchrysanthemum6.chatgpt.site/NOTICE.txt)',
        'Accept-Encoding': 'gzip', 'Accept': 'application/json'})
    print('One query:', url, BBOX, flush=True)
    try:
        with urllib.request.urlopen(req, timeout=115) as r:
            body = r.read(64 * 1024 * 1024)
            if r.headers.get('Content-Encoding') == 'gzip':
                body = gzip.decompress(body)
            if not body.lstrip().startswith(b"{"):
                raise SystemExit(f"Expected JSON, received {r.headers.get('Content-Type')} {len(body)} bytes; not saved.")
            doc = json.loads(body)
    except (ValueError, OSError, urllib.error.URLError) as error:
        raise SystemExit(f'Snapshot not saved: {error}. No automatic retry.') from None
    if doc.get('remark') or not doc.get('elements') or not doc.get('osm3s', {}).get('timestamp_osm_base'):
        raise SystemExit(doc.get('remark', 'Missing elements/timestamp; refusing partial data'))
    data = {'source': url, 'query': QL, 'response': doc}
    with gzip.open(path, 'xt', compresslevel=5, encoding='utf8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print(doc['osm3s']['timestamp_osm_base'], len(doc['elements']), 'elements cached outside the site')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('cache', type=Path, nargs='?')
    p.add_argument('--endpoint', choices=ENDPOINTS, default=ENDPOINTS[0])
    p.add_argument('--query', action='store_true')
    args = p.parse_args()
    if args.query:
        print(QL)
    elif args.cache:
        fetch(args.endpoint, args.cache)
    else:
        p.error('Pass a path to a new .json.gz file outside the checkout, or --query')
