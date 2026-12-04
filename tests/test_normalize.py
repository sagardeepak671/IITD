import unittest
from scripts import normalize as n


class NormalizeTests(unittest.TestCase):
    def test_height_units_and_warning(self):
        self.assertEqual(n.height({'height':'32 ft'}, 'academic'), (9.75,'source_verified','OSM height'))
        self.assertEqual(n.height({'building:levels':'4'}, 'academic')[:2], (13.2,'estimated'))
        self.assertEqual(n.height({'height':'unknown'}, 'hostel')[0], 13)

    def test_reject_degenerate_and_crossing_rings(self):
        self.assertFalse(n.valid_ring([(1,1), (2,2), (1,2), (2,1), (1,1)]))
        self.assertFalse(n.valid_ring([(1,1), (2,2), (1,2), (2,2), (1,1)]))
        self.assertTrue(n.valid_ring([(1,1), (2,1), (2,2), (1,1)]))

    def test_multipolygon_member_reversal_and_hole(self):
        def way(role, points):
            return {'type':'way','role':role,'geometry':[{'lon':x,'lat':y} for x,y in points]}
        shape = n.polygons({'type':'relation','tags':{'type':'multipolygon'}, 'members':[
            way('outer',[(1,1),(2,1),(2,2)]),
            way('outer',[(1,1),(1,2),(2,2)]),
            way('outer',[(4,4),(5,4),(5,5),(4,5),(4,4)]),
            way('inner',[(1.2,1.2),(1.5,1.2),(1.5,1.5),(1.2,1.5),(1.2,1.2)]),
        ]})
        self.assertEqual(len(shape), 2)
        self.assertFalse(n.in_polygon((1.3,1.3), shape[0]))
        self.assertTrue(n.in_polygon((1.8,1.7), shape[0]))

    def test_access_foot_override_and_conditional(self):
        self.assertFalse(n.permitted({'access':'private'}))
        self.assertTrue(n.permitted({'access':'private','foot':'yes'}))
        self.assertFalse(n.permitted({'access':'yes','foot':'no'}))
        self.assertFalse(n.permitted({'access':'permissive','access:conditional':'Mo-Su 5:00-23:59'}))
        self.assertTrue(n.permitted({'access':'permissive','access:conditional':'24/7'}))
