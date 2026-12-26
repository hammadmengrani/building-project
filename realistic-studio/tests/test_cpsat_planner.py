import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from cpsat_planner import HAS_ORTOOLS, solve_rectangular_rooms
from geometry import validate
from intent import DesignBrief
from planner import MIN_AREA, compile_brief, shared


SAMPLE_BRIEF = {
    'action': 'new',
    'shape': 'rectangle',
    'width': 10.0,
    'depth': 12.2,
    'storeys': 1,
    'entrance': 'front-center',
    'interior_style': 'modern',
    'adjacencies': [['kitchen', 'lounge'], ['bath1', 'bed1']],
    'separations': [['kitchen', 'bed1']],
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
            'id': 'bed2',
            'name': 'Bedroom 2',
            'kind': 'bedroom',
            'zone': 'rear',
            'target_area': 13.0,
            'furniture': ['bed', 'wardrobe', 'ac_unit', 'ceiling_fan'],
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
            'target_area': 6.5,
            'furniture': ['toilet', 'basin', 'shower'],
        },
    ],
}


class CPSATPlannerTests(unittest.TestCase):
    def test_intent_accepts_adjacencies_and_separations(self):
        brief = DesignBrief.model_validate(SAMPLE_BRIEF)
        self.assertEqual([['kitchen', 'lounge'], ['bath1', 'bed1']], brief.adjacencies)
        self.assertEqual([['kitchen', 'bed1']], brief.separations)

    def test_compile_brief_produces_valid_scene(self):
        scene = compile_brief(SAMPLE_BRIEF)
        self.assertEqual([], validate(scene))
        lounge = next(r for r in scene['rooms'] if r['id'] == 'lounge')
        area = lounge['width'] * lounge['depth']
        # Even without CP-SAT, scene must remain valid; with CP-SAT lounge stays close to target!
        if HAS_ORTOOLS:
            self.assertLess(area, 42.0, f'TV Lounge stretched too much: {area:.1f} m2')

    @unittest.skipUnless(HAS_ORTOOLS, 'ortools not installed yet')
    def test_cpsat_solver_respects_targets_and_adjacency(self):
        brief = DesignBrief.model_validate(SAMPLE_BRIEF)
        rooms = solve_rectangular_rooms(brief, MIN_AREA)
        self.assertIsNotNone(rooms)
        by_id = {r['id']: r for r in rooms}
        self.assertEqual({'lounge', 'bed1', 'bed2', 'kitchen', 'bath1'}, set(by_id))
        # Kitchen should share a wall with TV Lounge when feasible.
        self.assertIsNotNone(shared(by_id['kitchen'], by_id['lounge']))
        # TV Lounge should stay reasonably close to its 24 m² target (not 50 m²!).
        lounge_area = by_id['lounge']['width'] * by_id['lounge']['depth']
        self.assertLess(lounge_area, 40.0)


if __name__ == '__main__':
    unittest.main()
