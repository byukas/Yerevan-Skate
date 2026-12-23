"""Build the downloadable, versioned ODbL POI layer; no live API in the game.

python tools/venues.py ../snapshot.json.gz
Python >=3.10, shapely>=2. The raw response must not be in the project.
"""
import argparse
from collections import defaultdict, Counter
import gzip
import hashlib
import json
from pathlib import Path
import re
import unicodedata
from shapely import Point, LineString, Polygon, STRtree, make_valid, unary_union
from shapely.ops import polygonize
from overpass import PUBLIC, BBOX, LON, LAT, SX, SZ, X, Z, E, S, QL, ENDPOINTS

AMENITIES = {
    'cafe': ('coffee', 'Кафе'), 'ice_cream': ('coffee', 'Мороженое'),
    'restaurant': ('food', 'Ресторан'), 'fast_food': ('food', 'Быстрое питание'),
    'food_court': ('food', 'Фуд-корт'), 'bar': ('bar', 'Бар'), 'pub': ('bar', 'Паб'),
    'biergarten': ('bar', 'Пивной сад'), 'nightclub': ('bar', 'Ночной клуб'),
    'cinema': ('art', 'Кинотеатр'), 'theatre': ('art', 'Театр'), 'arts_centre': ('art', 'Арт-центр'),
    'library': ('art', 'Библиотека'), 'music_venue': ('art', 'Концертная площадка'),
    'bank': ('service', 'Банк'), 'bureau_de_change': ('service', 'Обмен валюты'),
    'pharmacy': ('service', 'Аптека'), 'post_office': ('service', 'Почта'),
    'car_rental': ('service', 'Автопрокат'), 'marketplace': ('shop', 'Рынок'),
    'community_centre': ('art', 'Культурный центр'),
}
TOURISM = {
    'hotel': ('stay', 'Гостиница'), 'hostel': ('stay', 'Хостел'), 'motel': ('stay', 'Мотель'),
    'museum': ('art', 'Музей'), 'gallery': ('art', 'Галерея'),
    'attraction': ('art', 'Достопримечательность'),
}
LEISURE = {'fitness_centre': 'Фитнес-клуб', 'sports_centre': 'Спортцентр',
           'bowling_alley': 'Боулинг', 'dance': 'Танцевальная площадка',
           'amusement_arcade': 'Игровой зал', 'escape_game': 'Квест',
           'park': 'Парк', 'stadium': 'Стадион', 'swimming_pool': 'Бассейн'}
SHOPS = {
    'bicycle':'Веломагазин','supermarket':'Супермаркет','mall':'Торговый центр',
    'convenience':'Продукты','department_store':'Универмаг','clothes':'Одежда',
    'shoes':'Обувь','sports':'Спорттовары','books':'Книжный магазин',
    'confectionery':'Сладости','coffee':'Магазин кофе','tea':'Магазин чая',
    'alcohol':'Вино и напитки','beverages':'Напитки','florist':'Цветы',
    'health_food':'Здоровое питание','greengrocer':'Фрукты и овощи','butcher':'Мясная лавка',
    'beauty':'Салон красоты','hairdresser':'Парикмахерская','jewelry':'Ювелирный магазин',
    'cosmetics':'Косметика','perfumery':'Парфюмерия','travel_agency':'Турагентство',
    'gift':'Подарки','electronics':'Электроника','mobile_phone':'Мобильные телефоны',
    'computer':'Компьютеры','toys':'Игрушки','optician':'Оптика','pet':'Зоомагазин',
    'laundry':'Прачечная','dry_cleaning':'Химчистка','tailor':'Ателье','art':'Искусство',
    'outpost':'Пункт выдачи','houseware':'Товары для дома','copyshop':'Копицентр','kiosk':'Киоск',
    'photo':'Фототовары','shoe_repair':'Ремонт обуви','wine':'Винотека','bag':'Сумки',
    'ticket':'Билетная касса','car_parts':'Автозапчасти','musical_instrument':'Музыкальные инструменты',
    'watch':'Часы','watches':'Часы','massage':'Массажный салон','appliance':'Бытовая техника',
    'furniture':'Мебель','hardware':'Хозяйственный магазин','stationery':'Канцтовары',
}
OFFICES = {'company':'Компания', 'it':'IT-компания', 'telecommunication':'Связь',
           'insurance':'Страховая компания', 'financial':'Финансы', 'coworking':'Коворкинг',
           'estate_agent':'Недвижимость', 'travel_agent':'Турагентство', 'newspaper':'Редакция',
           'advertising_agency':'Рекламное агентство','construction_company':'Строительная компания',
           'association':'Ассоциация', 'ngo':'Организация', 'educational_institution':'Учебный центр',
           'research':'Исследовательский центр', 'logistics':'Логистика', 'architect':'Архитектурное бюро',
           'consulting':'Консалтинг', 'employment_agency':'Кадровое агентство',
           'accountant':'Бухгалтерия', 'publisher':'Издательство', 'yes':'Офис'}


def classify(t):
    if t.get('access') in ('no','private') or any(t.get(f) not in (None, 'no') for f in (
            'disused','abandoned','demolished','construction','proposed','ruins')):
        return None
    a, shop, tourism, office = (t.get(k) for k in ('amenity','shop','tourism','office'))
    if a in AMENITIES:
        return AMENITIES[a]
    if tourism in TOURISM:
        return TOURISM[tourism]
    if shop and shop not in ('no','vacant','disused','closed','abandoned','construction','tobacco',
                             'e-cigarette','erotic','weapons','gun','firearms','adult','betting','lottery','bookmaker','hunting','tobacco;alcohol','adult_store','cannabis'):
        if shop in ('bakery', 'pastry'):
            return 'coffee', 'Пекарня' if shop == 'bakery' else 'Кондитерская'
        if shop in ('beauty','hairdresser','travel_agency','laundry','dry_cleaning','tailor','outpost','copyshop','shoe_repair','ticket','massage'):
            return 'service', SHOPS[shop]
        return 'shop', SHOPS.get(shop, 'Магазин')
    if office in OFFICES:
        return 'work', OFFICES[office]
    if t.get('craft') in ('photographer','shoemaker','tailor','jeweller','watchmaker','printer',
                          'car_repair','electronics_repair','handicraft'):
        return 'service', 'Мастерская'
    if t.get('leisure') in LEISURE:
        return 'art', LEISURE[t['leisure']]
    return None


def safe(s, limit=115):
    # Never publish arbitrary OSM tags, metadata, URLs, phone numbers or bidi controls.
    if not s or not isinstance(s, str):
        return ''
    s = ' '.join(unicodedata.normalize('NFC', s).split())
    if (len(s)>limit or any(unicodedata.category(c)[0]=='C' for c in s)
            or re.search(r'[<>@]|https?://|www\.|(?:\d[\s-]*){8}',s,re.I)):
        return ''
    return s


def normal(s):
    return re.sub(r'[\W_]', '', unicodedata.normalize('NFKC',s).casefold())


def point(c):
    return ((c['lon']-LON)*SX, (LAT-c['lat'])*SZ)


def polys(g):
    if g.geom_type=='Polygon':
        if not g.is_empty and g.area>.15:
            yield g
    elif g.geom_type in ('GeometryCollection','MultiPolygon'):
        for o in g.geoms:
            yield from polys(o)


def area_of(g):
    if not g.is_valid:
        g = make_valid(g)
    a = list(polys(g))
    return unary_union(a) if a else None


def geometry(o):
    """Only genuine source geometry: no bounding-box centre or guessed relation coordinates."""
    def path(v):
        p = v.get('geometry') or []
        return [point(c) for c in p] if len(p)>1 and all(p) else []
    if o['type']=='node':
        return Point(point(o))
    if o['type']=='way':
        line = path(o)
        if not line:
            return None
        if line[0] == line[-1] and len(line)>3:
            return area_of(Polygon(line))
        return LineString(line)
    members = o.get('members', [])
    if o.get('tags',{}).get('type') not in ('multipolygon', 'boundary'):
        labels = [m for m in members if m.get('role')=='label' and 'lat' in m]
        return Point(point(labels[0])) if len(labels)==1 else None
    loops = {'outer': [], 'inner': []}
    for m in members:
        r = m.get('role') or 'outer'
        if r not in loops or m['type']!='way':
            continue
        line = path(m)
        if not line:
            return None
        loops[r].append(LineString(line))
    outer = unary_union(list(polygonize(loops['outer'])))
    if loops['inner']:
        inner = unary_union(list(polygonize(loops['inner'])))
        if inner.is_empty:
            return None
        outer = outer.difference(inner)
    return area_of(outer)


def anchor(g):
    if g.geom_type=='LineString':
        return g.interpolate(.5,normalized=True)
    if g.geom_type=='MultiPolygon':
        g = max(g.geoms,key=lambda a:a.area)
    return g.representative_point()


def identity(o):
    return o['type'][0]+str(o['id'])


def location(t):
    street = safe(t.get('addr:street') or t.get('addr:place'), 90)
    number = safe(t.get('addr:housenumber'), 17)
    if not re.match(r'^\d[\w ./-]{0,16}$',number) or len(re.findall(r'\d',number)) > 7:
        number = ''
    return street, number


def street_dictionary(objects):
    # Use a Russian street alias only when OSM explicitly links the two on a road.
    dictionary = defaultdict(set)
    for o in objects:
        t = o.get('tags', {})
        ru = safe(t.get('name:ru'))
        if not ru or not t.get('highway') or o['type']!='way':
            continue
        for lang in ('name','name:hy','name:ru','name:en'):
            k = normal(safe(t.get(lang)))
            if k:
                dictionary[k].add(ru)
    return {k:next(iter(v)) for k,v in dictionary.items() if len(v)==1}


class Addresses:
    """No nearest-neighbour interpolation. Never borrow a neighbouring business's address."""
    def __init__(self, shapes):
        buildings, self.items = [], []
        for oid, tags, g in shapes:
            if tags.get('building') not in (None,'no','construction','ruins') and g.geom_type in ('Polygon','MultiPolygon'):
                buildings.append(g)
                self.items.append([oid,location(tags),[]])
        self.tree = STRtree(buildings)
        for oid, tags, g in shapes:
            if g.geom_type!='Point' or any(k in tags for k in (
                    'shop','office','amenity','tourism','craft','leisure','addr:unit','addr:flats','addr:door')):
                continue
            addr = location(tags)
            if not all(addr):
                continue
            matches = self.tree.query(g,predicate='covered_by')
            if len(matches) == 1:
                self.items[matches[0]][2].append((oid,addr))

    def resolve(self,t,g):
        street,number = location(t)
        if street and number:
            return street,number,'own',''
        found = self.tree.query(g,predicate='covered_by')
        if len(found)==1:
            bid,(bs,bn),points = self.items[found[0]]
            candidates = {(a,b) for _,(a,b) in points}
            if bs and bn:
                candidates.add((bs,bn))
            if len(candidates)==1:
                a,b = candidates.pop()
                if (all(not x or normal(x)==normal(a) for x in (street,bs)) and
                        all(not x or normal(x)==normal(b) for x in (number,bn))):
                    if bs and bn:
                        return a,b,'building',bid
                    return a,b,'point',min(p[0] for p in points)
        return (street,'','street','') if street else ('','','none','')


def names(t):
    # Base value is kept even when OSM supplied a different local or translated name.
    vals = [safe(t.get(k)) for k in ('name','name:hy','name:ru','name:en')]
    if not (any(vals[:3]) and any(c.isalpha() for s in vals[:3] for c in s)):
        return None
    return vals


def dedup(rows):
    # Prefer directly tagged sites. Only conflate nearby matching names in the same
    # category; never merge two explicitly different premises of a chain.
    keep, lookup = [], defaultdict(list)
    rank = {v:k for k,v in enumerate(['own','building','point','street','none'])}
    rows.sort(key=lambda r:(rank[r['source']],-sum(bool(x) for x in r['names']),r['id']))
    for v in rows:
        found = False
        keys = {(v['category'],normal(n)) for n in v['names'] if len(normal(n))>=2}
        for key in keys:
            for old in lookup[key]:
                if v['num'] and old['num'] and (v['num']!=old['num'] or v['street']!=old['street']):
                    continue
                dd = (v['x']-old['x'])**2+(v['z']-old['z'])**2
                same_address = bool(v['num'] and v['num']==old['num'] and v['street']==old['street'])
                if dd<=6**2 or (same_address and dd<=25**2) or (v['id'][0]!=old['id'][0] and dd<=22**2 and
                        (old['g'].covers(v['g']) or v['g'].covers(old['g']))):
                    found = True
                    break
            if found:
                break
        if not found:
            keep.append(v)
            for key in keys:
                lookup[key].append(v)
    return sorted(keep,key=lambda v:v['id'])


def pack(cache):
    with gzip.open(cache, 'rt', encoding='utf8') as inp:
        payload = json.load(inp)
    if payload['query']!=QL or payload['source'] not in [*ENDPOINTS,'local:osm3s_query']:
        raise SystemExit('Unknown source or query; refusing to overwrite data')
    doc = payload['response']
    if doc.get('remark') or not doc.get('elements') or not doc.get('osm3s',{}).get('timestamp_osm_base'):
        raise SystemExit('Incomplete Overpass data')
    objects = doc['elements']
    dictionary = street_dictionary(objects)
    shapes = []
    for o in objects:
        tags = o.get('tags',{})
        if not (tags.get('building') or tags.get('addr:housenumber') or (classify(tags) and names(tags))):
            continue
        g = geometry(o)
        if g is not None and not g.is_empty:
            shapes.append((identity(o),tags,g))
    addresses = Addresses(shapes)
    rows = []
    for oid,t,g in shapes:
        kind, title = classify(t), names(t)
        if not (kind and title):
            continue
        p = anchor(g)
        if not (X<=p.x<=E and Z<=p.y<=S):
            continue
        a,b,source,ref = addresses.resolve(t,g)
        ar = safe(t.get('addr:street:ru')) if a and t.get('addr:street')==a else ''
        rows.append(dict(id=oid,x=round(p.x,1),z=round(p.y,1),category=kind[0],kind=kind[1],
            names=title,street=a,ru=ar or dictionary.get(normal(a),''),num=b,source=source,ref=ref,g=g))
    good = dedup(rows)
    stats = {'rawElements':len(objects), 'beforeDedup':len(rows),'count':len(good),
             'addresses':dict(sorted(Counter(o['source'] for o in good).items())),
             'groups':dict(sorted(Counter(o['category'] for o in good).items())),
             'objects':dict(sorted(Counter(o['id'][0] for o in good).items()))}
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    if len(good)<1000 or len(stats['groups'])!=8:
        raise SystemExit('Unexpected coverage, refusing partial response')
    streets = sorted({(v['street'],v['ru']) for v in good})
    st = {s:i for i,s in enumerate(streets)}
    items = [[v['id'],v['x'],v['z'],v['category'],v['kind'],*v['names'],st[v['street'],v['ru']],
              v['num'],v['source'],v['ref']] for v in good]
    layer = {'format':1,'credit':'© OpenStreetMap contributors · ODbL 1.0',
             'license':'https://www.openstreetmap.org/copyright','bbox':BBOX,'origin':[LON,LAT],
             'scale':[SX,SZ],'source':payload['source'],'base':payload.get('input',{}),
             'generator':doc['generator'],'timestamp':doc['osm3s']['timestamp_osm_base'],
             'querySHA256':hashlib.sha256(QL.encode()).hexdigest(),'stats':stats,
             'columns':['osm','x','z','group','category:ru','name','name:hy','name:ru','name:en',
                        'streetIndex','addr:housenumber','source','sourceOSM'],
             'streetColumns':['addr:street or addr:place','verified Russian alias'],
             'streets':streets,'places':items}
    raw = json.dumps(layer,ensure_ascii=False,separators=(',',':')).encode()
    comp = gzip.compress(raw,mtime=0)
    print('JSON bytes:',len(raw), 'GZip:',len(comp))
    (PUBLIC/'places.json.gz').write_bytes(comp)


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache',type=Path)
    pack(parser.parse_args().cache)
