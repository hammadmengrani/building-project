import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from geometry import validate
from planner import compile_brief
from services import electrical_plan, plumbing_plan


class NewComponentsAndMEPTests(unittest.TestCase):
    def test_new_components_compile_and_drive_enhanced_mep(self):
        brief = {
            'action': 'new',
            'shape': 'rectangle',
            'width': 10.0,
            'depth': 12.0,
            'storeys': 1,
            'interior_style': 'modern',
            'wall_color': {'r': 0.92, 'g': 0.91, 'b': 0.88},
            'accent_color': {'r': 0.25, 'g': 0.35, 'b': 0.45},
            'roof_color': {'r': 0.3, 'g': 0.32, 'b': 0.35},
            'furniture_color': {'r': 0.55, 'g': 0.45, 'b': 0.36},
            'rooms': [
                {
                    'id': 'lounge',
                    'name': 'TV Lounge',
                    'kind': 'living',
                    'zone': 'front',
                    'target_area': 24.0,
                    'furniture': ['sofa', 'table', 'media_console', 'tv', 'ac_unit', 'ceiling_fan'],
                },
                {
                    'id': 'bed1',
                    'name': 'Master Bedroom',
                    'kind': 'bedroom',
                    'zone': 'rear',
                    'target_area': 16.0,
                    'furniture': ['bed', 'wardrobe', 'tv', 'ac_unit', 'ceiling_fan'],
                },
                {
                    'id': 'kitchen',
                    'name': 'Kitchen',
                    'kind': 'kitchen',
                    'zone': 'front',
                    'target_area': 12.0,
                    'furniture': ['kitchen', 'fridge', 'stove', 'washer'],
                },
                {
                    'id': 'bath1',
                    'name': 'Bathroom',
                    'kind': 'bathroom',
                    'zone': 'rear',
                    'target_area': 6.0,
                    'furniture': ['toilet', 'basin', 'shower'],
                },
            ],
        }

        scene = compile_brief(brief)
        self.assertEqual([], validate(scene))

        furn_kinds = {f['kind'] for f in scene['furniture']}
        for expected in ('tv', 'media_console', 'ac_unit', 'ceiling_fan', 'fridge', 'stove', 'washer'):
            self.assertIn(expected, furn_kinds)

        e_plan = electrical_plan(scene)
        e_circuits = set(e_plan['summary']['circuits'])
        for expected in ('lighting', 'power', 'ac', 'tv_data', 'kitchen', 'wet_exhaust'):
            self.assertIn(expected, e_circuits)
        for route in e_plan['routes']:
            for a, b in zip(route['points'], route['points'][1:]):
                self.assertLessEqual(sum(abs(x - y) > 1e-6 for x, y in zip(a, b)), 1)

        p_plan = plumbing_plan(scene)
        eq_kinds = {e['kind'] for e in p_plan['equipment']}
        for expected in ('valve', 'underground_tank', 'pump', 'overhead_tank', 'geyser'):
            self.assertIn(expected, eq_kinds)
        self.assertGreaterEqual(p_plan['summary']['floor_drain_count'], 2)
        self.assertTrue(any(f['kind'] == 'washer' for f in p_plan['fixtures']))
        for route in p_plan['routes']:
            for a, b in zip(route['points'], route['points'][1:]):
                self.assertLessEqual(sum(abs(x - y) > 1e-6 for x, y in zip(a, b)), 1)


if __name__ == '__main__':
    unittest.main()
