import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('fetch_osm', ROOT/'scripts/fetch_osm.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class FetchTests(unittest.TestCase):
    def setUp(self):
        self.config = json.loads((ROOT/'data/campus-config.json').read_text())
    def test_query(self):
        q = m.make_query(self.config)
        self.assertIn('way(283148869)', q)
        self.assertIn('nwr["building"]', q)
        self.assertIn('out body geom;', q)
        self.assertIn('28.535,77.178,28.554,77.202', q)
    def test_bbox(self):
        self.config['discoveryBbox'] = [0, 0, 1, 1]
        with self.assertRaises(ValueError): m.make_query(self.config)
    def test_boundary_type(self):
        self.config['candidateBoundary']['type'] = 'bad'
        with self.assertRaises(ValueError): m.make_query(self.config)
    def test_reject_errors(self):
        for data in [{}, {'elements':[]}, {'remark':'timeout', 'elements':[{}]}, {'elements':[{'type':'node','id':1}]}]:
            with self.subTest(data=data):
                with self.assertRaises(ValueError): m.validate(data)
    def test_valid_structure(self):
        self.assertEqual(m.validate({'elements':[{'type':'way','id':1,'tags':{'building':'yes'}}]}), {'way':1})
    def test_atomic_write(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'data.json'
            m.atomic_write(p,b'first')
            m.atomic_write(p,b'second')
            self.assertEqual(p.read_bytes(),b'second')
            self.assertEqual(list(Path(d).iterdir()),[p])

if __name__ == '__main__': unittest.main()
