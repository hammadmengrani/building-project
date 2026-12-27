import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from floorplan_raster import analyze_raster_floorplan, build_local_raster_packet, assign_semantics


def sample_raster():
    return {
        'project': {
            'plot_width_ft': 20.0,
            'plot_length_ft': 30.0,
            'pixel_bounds': {'width_px': 200.0, 'height_px': 300.0},
            'pixel_origin_px': [10.0, 20.0],
            'raster_canvas': {'width_px': 256.0, 'height_px': 256.0},
            'scale_ft_per_px': {'uniform': 0.1},
        },
        'rooms': [
            {
                'id': 'R01',
                'bbox_px': [10.0, 20.0, 110.0, 150.0],
                'area_sqft': 130.0,
                'role': 'room_candidate',
            },
            {
                'id': 'R02',
                'bbox_px': [110.0, 20.0, 210.0, 150.0],
                'area_sqft': 130.0,
                'role': 'room_candidate',
            },
        ],
        'doors': [
            {'id': 'D01', 'center_px': [110.0, 85.0], 'rooms': ['R01', 'R02']},
        ],
        'windows': [
            {'id': 'W01', 'center_px': [60.0, 20.0], 'room_id': 'R01'},
        ],
        'connections': [{'from': 'R01', 'to': 'R02', 'via': 'D01'}],
        'ocr': {
            'engine': 'tesseract',
            'image': {'width': 800, 'height': 1000},
            'lines': [
                {'text': 'BEDROOM', 'box': [0.10, 0.10, 0.30, 0.13], 'conf': 92.0},
                {'text': "12' x 14'", 'box': [0.10, 0.18, 0.30, 0.20], 'conf': 85.0},
                {'text': 'KITCHEN', 'box': [0.60, 0.10, 0.80, 0.13], 'conf': 95.0},
                {'text': 'PLOT 20 x 30 ft', 'box': [0.40, 0.90, 0.60, 0.95], 'conf': 90.0},
            ],
            'words': [],
        },
    }


def groq_reply(packet):
    return SimpleNamespace(choices=[SimpleNamespace(
        message=SimpleNamespace(content=json.dumps(packet)),
        finish_reason='stop',
    )])


class FloorPlanRasterTests(unittest.TestCase):
    def test_local_packet_uses_raster_geometry_and_ocr_labels(self):
        packet, semantic = build_local_raster_packet(sample_raster())
        self.assertEqual('PLOT 20 x 30 ft', packet['plan']['total_size_text'])
        self.assertEqual('ft', packet['plan']['units'])
        rooms = {room['id']: room for room in packet['rooms']}
        self.assertEqual('Bedroom', rooms['R01']['name'])
        self.assertEqual('bedroom', rooms['R01']['type'])
        self.assertEqual({'width': 12.0, 'depth': 14.0, 'unit': 'ft'}, rooms['R01']['written_size'])
        self.assertEqual('Kitchen', rooms['R02']['name'])
        self.assertEqual('kitchen', rooms['R02']['type'])
        self.assertEqual([0.0, 0.0, 0.5, 0.433333], rooms['R01']['box'])
        self.assertEqual([0.5, 0.0, 0.5, 0.433333], rooms['R02']['box'])
        self.assertEqual(1, len(packet['doors']))
        door = packet['doors'][0]
        self.assertEqual({'R01', 'R02'}, {door['room_id'], door['connects_to']})
        self.assertIn(door['wall'], ('north', 'south', 'east', 'west'))
        self.assertEqual(1, len(packet['windows']))
        self.assertEqual('R01', packet['windows'][0]['room_id'])
        self.assertEqual(['R01', 'R02'], [room['id'] for room in semantic['rooms']])
        self.assertIn('PLOT 20 x 30 ft', semantic['plan_ocr_text'])

    def test_text_only_groq_merges_semantics_without_changing_geometry(self):
        calls = []

        class Completions:
            def create(self, **kwargs):
                calls.append(kwargs)
                return groq_reply({
                    'plan': {'units': 'ft', 'total_size_text': '20 x 30 ft', 'has_scale_bar': False},
                    'rooms': [
                        {'id': 'R01', 'name': 'Master Bedroom', 'type': 'bedroom', 'written_size': None, 'confidence': 0.96},
                        {'id': 'R02', 'name': 'Kitchen', 'type': 'kitchen', 'written_size': None, 'confidence': 0.93},
                        {'id': 'R99', 'name': 'Ignored', 'type': 'bedroom', 'written_size': None, 'confidence': 1},
                    ],
                    'warnings': ['Kitchen label copied from OCR.'],
                })

        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        with tempfile.TemporaryDirectory() as cache:
            result = analyze_raster_floorplan(
                sample_raster(),
                client=client,
                model_name='openai/gpt-oss-20b',
                cache_dir=Path(cache),
            )
        self.assertEqual(1, len(calls))
        request = calls[0]
        self.assertEqual('openai/gpt-oss-20b', request['model'])
        self.assertEqual({'type': 'json_object'}, request['response_format'])
        user_content = request['messages'][1]['content']
        self.assertIsInstance(user_content, str)
        self.assertNotIn('image_url', user_content)
        self.assertNotIn('base64', user_content)
        self.assertIn('R01', user_content)
        self.assertEqual('Master Bedroom', result.rooms[0].name)
        self.assertEqual('bedroom', result.rooms[0].type)
        self.assertEqual([0.0, 0.0, 0.5, 0.433333], result.rooms[0].box)
        self.assertEqual([0.5, 0.0, 0.5, 0.433333], result.rooms[1].box)
        self.assertEqual(2, len(result.rooms))
        self.assertEqual(1, len(result.doors))
        self.assertEqual(1, len(result.windows))
        self.assertIn('Kitchen label copied from OCR.', result.warnings)

    def test_rate_limit_falls_back_locally_and_sets_cooldown(self):
        class RateLimitError(Exception):
            def __init__(self):
                super().__init__('rate limited')
                self.response = SimpleNamespace(headers={'retry-after': '120'})

        calls = []

        class FailingClient:
            class chat:
                class completions:
                    @staticmethod
                    def create(**kwargs):
                        calls.append(kwargs)
                        raise RateLimitError()

        with tempfile.TemporaryDirectory() as cache:
            cache_path = Path(cache)
            result = analyze_raster_floorplan(
                sample_raster(),
                client=FailingClient(),
                model_name='openai/gpt-oss-20b',
                cache_dir=cache_path,
            )
            self.assertEqual(1, len(calls))
            self.assertEqual('Bedroom', result.rooms[0].name)
            self.assertEqual('Kitchen', result.rooms[1].name)
            self.assertTrue(any('rate limit' in warning for warning in result.warnings))
            self.assertTrue((cache_path / 'cooldown.json').exists())

            class MustNotCallClient:
                class chat:
                    class completions:
                        @staticmethod
                        def create(**kwargs):
                            raise AssertionError('Groq must not be called during cooldown')

            second = analyze_raster_floorplan(
                sample_raster(),
                client=MustNotCallClient(),
                model_name='openai/gpt-oss-20b',
                cache_dir=cache_path,
            )
            self.assertEqual(1, len(calls))
            self.assertEqual('Bedroom', second.rooms[0].name)
            self.assertTrue(any('cooldown' in warning for warning in second.warnings))

    def test_successful_groq_result_is_cached(self):
        calls = []

        class Completions:
            def create(self, **kwargs):
                calls.append(kwargs)
                return groq_reply({
                    'plan': {'units': 'ft', 'total_size_text': '20 x 30 ft', 'has_scale_bar': False},
                    'rooms': [
                        {'id': 'R01', 'name': 'Guest Bedroom', 'type': 'bedroom', 'written_size': None, 'confidence': 0.9},
                        {'id': 'R02', 'name': 'Kitchen', 'type': 'kitchen', 'written_size': None, 'confidence': 0.9},
                    ],
                    'warnings': [],
                })

        with tempfile.TemporaryDirectory() as cache:
            cache_path = Path(cache)
            first = analyze_raster_floorplan(
                sample_raster(),
                client=SimpleNamespace(chat=SimpleNamespace(completions=Completions())),
                model_name='openai/gpt-oss-20b',
                cache_dir=cache_path,
            )
            self.assertEqual(1, len(calls))
            self.assertEqual('Guest Bedroom', first.rooms[0].name)

            class MustNotCallClient:
                class chat:
                    class completions:
                        @staticmethod
                        def create(**kwargs):
                            raise AssertionError('Cached result should avoid Groq')

            second = analyze_raster_floorplan(
                sample_raster(),
                client=MustNotCallClient(),
                model_name='openai/gpt-oss-20b',
                cache_dir=cache_path,
            )
            self.assertEqual(1, len(calls))
            self.assertEqual('Guest Bedroom', second.rooms[0].name)

    def test_missing_ocr_still_returns_valid_packet(self):
        raster = sample_raster()
        raster['ocr'] = {'engine': 'unavailable', 'words': [], 'lines': [], 'text': ''}
        result = analyze_raster_floorplan(raster, api_key='')
        self.assertEqual(2, len(result.rooms))
        self.assertTrue(all(room.name == 'Unlabeled room' for room in result.rooms))
        self.assertTrue(any('OCR' in warning for warning in result.warnings))

    def test_uploaded_plan_regression_produces_valid_connected_scene(self):
        from floorplan_scene import scene_from_floorplan
        from geometry import validate

        sample_path = Path(__file__).resolve().parents[1] / 'output' / '8bb74b1252c844ab89b37d3b9acdbc04' / 'raster2seq-architectural.json'
        if not sample_path.exists():
            self.skipTest('Uploaded raster sample not present')
        raster = json.loads(sample_path.read_text())
        packet, _ = build_local_raster_packet(raster)
        self.assertEqual(9, len(packet['rooms']))
        names = {room['name'] for room in packet['rooms']}
        for expected in ('Bedroom 1', 'Bedroom 2', 'Bathroom', 'Lounge', 'Kitchen', 'Store', 'Drawing Room', 'Hall'):
            self.assertIn(expected, names)
        entrances = [door for door in packet['doors'] if door.get('entrance')]
        self.assertEqual(1, len(entrances))
        scene, _ = scene_from_floorplan(packet)
        self.assertEqual([], validate(scene))

    def test_groq_unlabeled_does_not_overwrite_local_fallback_label(self):
        class Completions:
            def create(self, **kwargs):
                return groq_reply({
                    'plan': {'units': 'ft', 'total_size_text': '20 x 30 ft', 'has_scale_bar': False},
                    'rooms': [
                        {'id': 'R01', 'name': 'Unlabeled room', 'type': 'other', 'written_size': None, 'confidence': 0.1},
                        {'id': 'R02', 'name': 'Unlabeled room', 'type': 'other', 'written_size': None, 'confidence': 0.1},
                    ],
                    'warnings': [],
                })

        raster = sample_raster()
        raster['rooms'][0]['role'] = 'circulation_candidate'
        raster['ocr'] = {'engine': 'unavailable', 'words': [], 'lines': [], 'text': ''}
        with tempfile.TemporaryDirectory() as cache:
            result = analyze_raster_floorplan(
                raster,
                client=SimpleNamespace(chat=SimpleNamespace(completions=Completions())),
                model_name='openai/gpt-oss-20b',
                cache_dir=Path(cache),
            )
        self.assertEqual('Lounge', result.rooms[0].name)
        self.assertEqual('living', result.rooms[0].type)

    def test_room_dimension_is_rejected_as_total_footprint(self):
        raster = sample_raster()
        # Add a stray room dimension outside room boxes and no valid plot line
        raster['ocr']['lines'] = [
            {'text': "12' x 14", 'box': [0.85, 0.90, 0.95, 0.95], 'conf': 80.0},
        ]
        packet, _ = build_local_raster_packet(raster)
        self.assertNotEqual("12' x 14", packet['plan']['total_size_text'])

        class Completions:
            def create(self, **kwargs):
                return groq_reply({
                    'plan': {'units': 'ft', 'total_size_text': "12' x 14", 'has_scale_bar': False},
                    'rooms': [
                        {'id': 'R01', 'name': 'Bedroom', 'type': 'bedroom', 'written_size': None, 'confidence': 0.9},
                        {'id': 'R02', 'name': 'Kitchen', 'type': 'kitchen', 'written_size': None, 'confidence': 0.9},
                    ],
                    'warnings': [],
                })

        with tempfile.TemporaryDirectory() as cache:
            result = analyze_raster_floorplan(
                raster,
                client=SimpleNamespace(chat=SimpleNamespace(completions=Completions())),
                model_name='openai/gpt-oss-20b',
                cache_dir=Path(cache),
            )
        self.assertNotEqual("12' x 14", result.plan.total_size_text)


if __name__ == '__main__':
    unittest.main()
