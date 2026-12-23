"""Unit tests for the importer. Offline; uses only small synthetic fixtures."""
import unittest
from shapely import Polygon, Point
from venues import Addresses, geometry, anchor, names, safe, dedup, classify, street_dictionary, QL, BBOX


class VenueTests(unittest.TestCase):
    def setUp(self):
        self.b = Polygon([(0,0),(10,0),(10,10),(0,10)], [[(4,4),(6,4),(6,6),(4,6)]])
        self.v = Point(2,2)
        self.tags = {'addr:street':'Example','addr:housenumber':'7Բ'}

    def test_frame(self):
        self.assertEqual(BBOX,[40.151579251,44.499910036,40.198409222,44.528089964])
        self.assertIn('out body geom',QL)
        self.assertIn('nwr[shop]',QL)

    def test_own_and_building(self):
        store=Addresses([('w1',dict(self.tags,building='yes'),self.b)])
        self.assertEqual(store.resolve({},self.v),('Example','7Բ','building','w1'))
        self.assertEqual(store.resolve({'addr:street':'Independent','addr:housenumber':'9'},self.v),
                         ('Independent','9','own',''))
        self.assertEqual(store.resolve({'addr:street':'Different'},self.v),('Different','','street',''))
        for outside in [Point(5,5),Point(10.01,5),Polygon([(1,1),(3,2),(14,5),(1,1)])]:
            self.assertEqual(store.resolve({},outside)[2],'none')

    def test_separate_address_node_never_guess_from_neighbours(self):
        base=('w1',{'building':'yes'},self.b)
        single=('n1',self.tags,Point(3,3))
        self.assertEqual(Addresses([base,single]).resolve({},self.v),('Example','7Բ','point','n1'))
        other=('n2',{'addr:street':'Example','addr:housenumber':'11'},Point(3,8))
        self.assertEqual(Addresses([base,single,other]).resolve({},self.v)[2],'none')
        for tags in [dict(self.tags,shop='yes'),dict(self.tags,amenity='cafe'),{**self.tags,'addr:unit':'23'}]:
            self.assertEqual(Addresses([base,('n3',tags,Point(3,3))]).resolve({},self.v)[2],'none')
        self.assertEqual(Addresses([base,single,('w2',{'building':'yes'},self.b)]).resolve({},self.v)[2],'none')

    def test_relation_anchor_avoids_courtyard(self):
        def ring(lo,hi):
            return [{'lon':44.51+x/100000,'lat':40.18+y/100000}
                    for x,y in [(lo,lo),(hi,lo),(hi,hi),(lo,hi),(lo,lo)]]
        o={'type':'relation','tags':{'type':'multipolygon'},'members':[
           {'type':'way','role':'outer','geometry':ring(0,10)[:3]},
           {'type':'way','role':'outer','geometry':ring(0,10)[2:]},
           {'type':'way','role':'inner','geometry':ring(2,8)}]}
        g=geometry(o)
        self.assertFalse(g.covers(g.centroid))
        self.assertTrue(g.covers(anchor(g)))
        self.assertIsNone(geometry({'type':'way','geometry':[None,None]}))

    def test_dedup(self):
        def row(n,x,h):
            return {'id':n,'x':x,'z':0,'names':['One'],'category':'food','street':'Example',
                    'source':'own','num':h,'g':Point(x,0)}
        records=[row('n1',1,'7'),row('n2',14,'7'),row('n3',2,'8'),row('n4',200,'7')]
        self.assertEqual([v['id'] for v in dedup(records)],['n1','n3','n4'])

    def test_whitelist_and_language(self):
        self.assertFalse(classify({'shop':'yes','access':'private'}))
        self.assertFalse(classify({'amenity':'cafe','disused':'yes'}))
        self.assertFalse(classify({'office':'private'}))
        for s in ['+123456789','<script>','test@example.org','a\u202eb','https://sample.test']:
            self.assertFalse(safe(s))
        self.assertFalse(names({'phone':'99999999999'}))
        bilingual={'type':'way','tags':{'name':'Example','name:ru':'Пример','highway':'secondary'}}
        self.assertEqual(street_dictionary([bilingual]),{'example':'Пример','пример':'Пример'})
        other={'type':'way','tags':{'name':'Example','name:ru':'Другая','highway':'primary'}}
        self.assertNotIn('example',street_dictionary([bilingual,other]))


if __name__ == '__main__':
    unittest.main()
