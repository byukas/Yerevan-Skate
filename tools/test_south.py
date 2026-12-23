"""Offline acceptance of the new geometry, original district and OSM placements."""
from pathlib import Path
from hashlib import sha256
import gzip
import json
import math
import unittest

from shapely import LineString, Point, Polygon, STRtree

ROOT=Path(__file__).resolve().parents[1]/'public'
ATLAS=json.loads((ROOT/'kentron.json').read_text(encoding='utf8'))
PLACES=json.loads(gzip.decompress((ROOT/'places.json.gz').read_bytes()))
FRONTS=json.loads(gzip.decompress((ROOT/'frontages.json.gz').read_bytes()))
ROUTE='349244308 482594541 138007446 224320938 1547300896 571073622 684986438 571073624 119028151 1347759260 133360330 571273624 133360325 574560295 187640272 537777047 847899026 847899025 574562209 187645413'


def digest(data):
    return sha256(json.dumps(data,separators=(',',':'),allow_nan=False).encode()).hexdigest()


class SouthTests(unittest.TestCase):
    def test_unchanged_core(self):
        # The source of the fingerprints below is public 2.6, not this build.
        m=ATLAS
        self.assertEqual([m[k] for k in ('x0','z0','tile','cols','rows')],[-1200,-1600,400,6,13])
        self.assertEqual(digest(m['buildings'][:6226]),'f0ae3990a5bbdaebd17bc1da56bd55d2577402225174af971d04cf131e737508')
        self.assertEqual(digest(m['trees'][:7358]),'f20c8f271ff1b30967e2d413e81b001ac52a647595e0d426bf8b6c3fa17685fb')
        self.assertEqual(digest(m['walks'][:1641]),'e20e48fb25a58bd68da37561b1d2432be0cc373143921f32aca24c29daddac5c')
        for k in ('roads','buildings'):
            self.assertEqual(len({p[0] for p in m[k]}),len(m[k]))
        self.assertFalse(any(r[1]=='ladder' for r in m['roads']))

    def test_dem_has_one_shared_row(self):
        dem=ATLAS['dem']
        self.assertEqual((dem['columns'],dem['rows'],dem['step']),(121,261,20))
        h=dem['heights']
        self.assertEqual(len(h),121*261)
        self.assertEqual(digest(h[:121*161]),'ca60aebb9b99617470ad76148f3c65ca97c1698ee352e9ce4dc99bf00f5e698b')
        self.assertLess(max(abs(h[i]-h[i+121]) for i in range(159*121,161*121)),2.3)
        self.assertTrue(all(math.isfinite(v) for v in h))

    def test_real_tigran_mets_chain_reaches_station_square(self):
        m=ATLAS
        roads={r[0]:r for r in m['roads']}
        pts=[]
        for oid in ROUTE.split():
            wid,kind,w,path,label=roads['w'+oid]
            self.assertEqual(label,'проспект Тиграна Меца')
            self.assertEqual(kind,'primary')
            self.assertGreaterEqual(w,6.2)
            if pts:self.assertEqual(pts[-1],path[0])
            pts.extend(path[1 if pts else 0:])
        route=LineString(pts)
        self.assertAlmostEqual(route.length,2510,delta=.05)
        self.assertLess(route.distance(Point(-381.67,3190.78)),61)
        self.assertEqual(sum(min(z for x,z in p)<1600<max(z for x,z in p) for _,_,_,p,_ in m['roads']),52)
        shapes={wid:Polygon(r[0],r[1:]).buffer(0) for wid,_,_,r,_ in m['buildings']}
        self.assertEqual(len(STRtree(list(shapes.values())).query(route,predicate='dwithin',distance=7.4)),0)
        self.assertEqual(len(shapes['r17797379'].interiors),2)
        self.assertTrue(any(pts[0][1]<800 and pts[-1][1]>3200 and
                            LineString(pts).distance(Point(-51,1600))<7 for pts,*_ in m['cars']))
        for kind in ('cars','walks'):
            self.assertTrue(all(len(pts)>1 and all(a!=b for a,b in zip(pts,pts[1:])) for pts,*_ in m[kind]))

    def test_existing_directory_and_verified_hosts(self):
        self.assertEqual(ATLAS['timestamp'],PLACES['timestamp'])
        self.assertEqual(PLACES['timestamp'],FRONTS['timestamp'])
        self.assertEqual(PLACES['bbox'],[40.151579251,44.499910036,40.198409222,44.528089964])
        by_id={p[0]:p for p in PLACES['places']}
        old=sorted(p[:9]+PLACES['streets'][p[9]]+p[10:] for p in PLACES['places'] if p[2]<=1600)
        self.assertEqual(digest(old),'a3930369062b93499b502e2c9ab8d26ecf8f775828f72e2a0c5fd1037266a9f8')
        pairs=[(oid,host) for host,marks in FRONTS['houses'].items() for _,_,_,slots in marks
               for stripe in slots for oid in stripe]
        self.assertEqual(len(pairs),len({a for a,b in pairs}))
        self.assertTrue({b for _,b in pairs}<={b[0] for b in ATLAS['buildings']})
        self.assertTrue({a for a,_ in pairs}<=by_id.keys())
        existing=sorted((a,b) for a,b in pairs if by_id[a][2]<=1600)
        self.assertEqual(digest(existing),'f5383fea7ba61a1e8e4dd257149d0a7ea244afef77e0c256d8140a52c7f724d4')
        self.assertEqual((len(by_id)-len(old),len(pairs)-len(existing)),(353,290))
        self.assertIn(('n1459239555','r17797379'),pairs)


if __name__=='__main__':unittest.main()
