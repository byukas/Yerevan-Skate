"""Run with Python 3.10+ and Shapely 2. Optional STREETS_AREA and STREETS_PADS
point at the inputs for a full independent audit of the cached street layer."""
import json
import os
import unittest
from pathlib import Path
from math import cos, sin, hypot
from shapely import LineString, Point, Polygon, STRtree
from streets import masks, frame, pad_pose, read_tags, crossings, mark_kind, swing_clear, reservations

BASE = Path(__file__).resolve().parents[1]
DATA = json.loads((BASE/'public/kentron.json').read_text())
EXTRA = json.loads(Path(os.environ['STREETS_PADS']).read_text()) if os.getenv('STREETS_PADS') else []
ROADS, OWNERS, PADS, _ = masks(DATA, EXTRA)
crosspads = [frame(x,z,a,band+.54,width+3.2,k) for x,z,a,width,band,k,*_ in DATA['crossings']]
if os.getenv('STREETS_AREA'):
    records = read_tags(Path(os.environ['STREETS_AREA']), DATA)
    marks, crosspads = crossings(DATA['roads'], *records)
    assert DATA['crossings'] == marks, 'The packaged crossings should reproduce from this snapshot'


class StreetAudit(unittest.TestCase):
    def test_uncertain_and_absent_markings(self):
        for node in ({}, {'crossing':'uncontrolled'}, {'crossing':'traffic_signals'},
                     {'crossing':'unmarked'}, {'crossing':'informal'}):
            self.assertIsNone(mark_kind(node, {}))
        self.assertIsNone(mark_kind({'crossing:markings':'no'}, {'crossing:markings':'yes'}))
        self.assertEqual(mark_kind({}, {'crossing:markings':'zebra:bicolour'}), 2)
        self.assertEqual(mark_kind({'crossing':'traffic_signals'}, {'crossing:markings':'zebra'}),1)

    def test_no_bench_leg_on_a_road_crosswalk_or_junction(self):
        obstacles=STRtree(ROADS+PADS+crosspads)
        benches=[]
        lamps=[]
        for x,z,a,side,variant in DATA['furniture']:
            lamps.append(Point(x,z).buffer(.197))
            if variant not in (1,3):
                continue
            # Start at the lamp's real frame and apply Three Y rotation
            # directly to the four corners (not the generator's helper).
            c,s=cos(-a-1.570796326795),sin(-a-1.570796326795)
            benches.append(Polygon([(x+c*i+s*j,z-s*i+c*j) for i,j in
                          [(-.355,-3.63),(.355,-3.63),(.355,-1.31),(-.355,-1.31)]]))
        self.assertEqual(len(benches),3183)
        self.assertEqual(obstacles.query(benches,predicate='dwithin',distance=.24).size,0)
        self.assertEqual(obstacles.query(lamps,predicate='intersects').size,0)
        self.assertEqual(STRtree(benches).query(benches,predicate='intersects').shape[1],len(benches))
        # Hand-placed skate ledges use the same positions for graphics and physics.
        platforms=[frame(-78,z,0,2.65,5.1) for z in [667,649,623,598]]
        platforms+=[frame(85+10*k,-131+4*k,0,2.56,7.1) for k in (-1,1)]
        self.assertEqual(STRtree(ROADS+crosspads).query(platforms,predicate='intersects').size,0)

    def test_junction_curbs_and_crossing_footprints(self):
        tree=STRtree(crosspads)
        for x,z,x1,z1,kind in DATA['edges']:
            line=LineString([(x*.01,z*.01),(x1*.01,z1*.01)])
            self.assertFalse(len(tree.query(line,predicate='dwithin',distance=.10)))
        # The archipelago of Cascade planting beds is broken at Isahakyan.
        beds=[frame(127-j*1.08+s*8.85,z,.06,9.46,14.54*.745)
              for j,z in [(3,-609.3),(4,-587.1)] for s in [-1,1]]
        self.assertEqual(STRtree(ROADS).query(beds,predicate='intersects').size,0)

    def test_no_stationary_overlaps_or_blocked_turns(self):
        parked=[pad_pose(row) for row in DATA['parked']]
        moving=STRtree([LineString(v[0]) for v in DATA['cars']])
        self.assertGreater(len(parked),1300)
        self.assertEqual(STRtree(parked).query(parked,predicate='intersects').shape[1],len(parked))
        self.assertEqual(STRtree(ROADS+PADS+crosspads).query(parked,predicate='intersects').size,0)
        self.assertFalse(any(not swing_clear(b,moving) for b in parked))
        self.assertEqual(DATA['locks'],reservations(DATA))

    def test_marks_are_on_surveyed_driveways(self):
        self.assertEqual(len(DATA['crossings']),519)
        seen=set()
        for x,z,theta,w,d,k,style,idx,nid in DATA['crossings']:
            self.assertNotIn(nid,seen)
            seen.add(nid)
            _,kind,width,line,_=DATA['roads'][idx]
            self.assertEqual(width,w)
            self.assertNotIn(kind, ('footway','pedestrian','steps','path'))
            self.assertLess(LineString(line).distance(Point(x,z)),.01)
            self.assertLess(abs(k),1.09)
            self.assertLessEqual(style,3)
            self.assertTrue(hypot(cos(theta),sin(theta))>.999)

if __name__=='__main__':
    unittest.main()
