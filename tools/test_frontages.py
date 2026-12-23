"""Synthetic checks for ambiguous hosts, inaccessible walls and orientation."""
import unittest
from shapely import Point
from frontages import Frontages, faces, host_for, pick


class PlacementTests(unittest.TestCase):
    def test_never_attach_to_another_house(self):
        self.assertIsNone(host_for('n9','own','',[]))
        self.assertIsNone(host_for('n9','own','',['w1','w2']))
        self.assertIsNone(host_for('n9','building','w1',['w3']))
        self.assertEqual(host_for('n9','building','w2',['w1','w2']), 'w2')
        self.assertEqual(host_for('w1','own','',['w1','w3']), 'w1')

    def test_face_normals_are_outward_both_windings(self):
        ring = [[0,0],[32,0],[32,16],[0,16]]
        for polygon in (ring, list(reversed(ring))):
            parts=list(faces(polygon))
            self.assertEqual(len(parts),6)
            for j,k,x,z,u,v,w in parts:
                self.assertGreater((x-16)*(-v)+(z-8)*u, 0)
                self.assertAlmostEqual(w,16)

    def test_neighbouring_wall_between_venue_and_road(self):
        city={'buildings':[
                   ['w1',15,7,[[[0,0],[20,0],[20,20],[0,20]]],'yes'],
                   ['w2',15,8,[[[0,-12],[20,-12],[20,-4],[0,-4]]],'yes']],
              'roads':[['w4','residential',5,[[-10,-20],[30,-20]],'улица']]}
        exposed=Frontages(city,[Point(10,-12)])
        self.assertEqual(len(exposed.slots('w1')),0)
        self.assertEqual(len(exposed.slots('w2')),1)
        open_side=exposed.slots('w2')[0]
        self.assertEqual(open_side[8],[0])
        self.assertIsNotNone(pick(open_side,Point(10,-11),'улица',False))
        self.assertIsNone(pick(open_side,Point(10,-20),'улица',False))
        self.assertIsNone(pick(open_side,Point(100,-11),'улица',False))


if __name__ == '__main__':
    unittest.main()
