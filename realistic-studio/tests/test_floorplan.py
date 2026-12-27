import base64
from io import BytesIO
import json
import os
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import floorplan
from floorplan import FLOORPLAN_MODEL, FLOORPLAN_PROMPT, analyze_floorplan, parse_json_content, sanitize_floorplan_payload
from floorplan_scene import scene_from_floorplan
from geometry import validate
from schema import Scene


def image_data_url(fmt='PNG', size=(128, 128), color='white'):
    buffer = BytesIO()
    Image.new('RGB', size, color).save(buffer, fmt)
    raw = buffer.getvalue()
    mime = {'PNG': 'image/png', 'JPEG': 'image/jpeg', 'WEBP': 'image/webp'}[fmt]
    return f'data:{mime};base64,' + base64.b64encode(raw).decode()


def sample_plan():
    return {
        'plan': {'units': 'm', 'total_size_text': '10 x 12 m', 'has_scale_bar': False, 'style': 'clean_digital'},
        'rooms': [
            {
                'id': 'r1', 'name': 'Drawing Room', 'type': 'living',
                'box': [0.1, 0.2, 0.35, 0.4],
                'written_size': {'width': 5.0, 'depth': 6.0, 'unit': 'm'},
                'confidence': 0.9,
            }
        ],
        'doors': [{'room_id': 'r1', 'wall': 'south', 'pos': 0.5, 'connects_to': None}],
        'windows': [{'room_id': 'r1', 'wall': 'north', 'pos': 0.4}],
        'warnings': [],
    }


def multiroom_feet_plan():
    plan = {
        'plan': {'units': 'ft', 'total_size_text': "30' x 40'", 'has_scale_bar': False, 'style': 'clean_digital'},
        'rooms': [],
        'doors': [],
        'windows': [],
        'warnings': [],
    }
    room_data = [
        ('r1', 'BEDROOM 1', 'bedroom', [0.11, 0.18, 0.21, 0.22], (12, 12, 'ft')),
        ('r2', 'BATHROOM', 'bathroom', [0.32, 0.18, 0.14, 0.15], (6, 8, 'ft')),
        ('r3', 'BEDROOM 2', 'bedroom', [0.46, 0.18, 0.21, 0.22], (11, 12, 'ft')),
        ('r4', 'Lounge', 'living', [0.25, 0.40, 0.25, 0.20], (12, 12, 'ft')),
        ('r5', 'KITCHEN', 'kitchen', [0.50, 0.40, 0.17, 0.20], (9, 10, 'ft')),
        ('r6', 'DRAWING ROOM', 'living', [0.11, 0.60, 0.21, 0.28], (12, 14, 'ft')),
        ('r7', 'STORE', 'storage', [0.42, 0.60, 0.11, 0.14], (6, 6, 'ft')),
    ]
    for rid, name, kind, box, size in room_data:
        plan['rooms'].append({
            'id': rid, 'name': name, 'type': kind, 'box': box,
            'written_size': {'width': size[0], 'depth': size[1], 'unit': size[2]},
            'confidence': 0.95,
        })
    plan['windows'] = [
        {'room_id': 'r1', 'wall': 'north', 'pos': 0.5},
        {'room_id': 'r4', 'wall': 'west', 'pos': 0.5},
        {'room_id': 'r5', 'wall': 'east', 'pos': 0.5},
    ]
    return plan


class FloorPlanTests(unittest.TestCase):

    def test_prompt_covers_schema_and_guardrails(self):
        self.assertEqual('qwen/qwen3.8-27b', FLOORPLAN_MODEL)
        for phrase in ('TOP-LEFT', 'NEVER return pixel coordinates', 'written_size', 'Record each opening ONCE', 'Format-only example'):
            self.assertIn(phrase, FLOORPLAN_PROMPT)

    def test_valid_analysis_sends_qwen_multimodal_json_request(self):
        calls = []
        packet = sample_plan()

        class Completions:
            def create(self, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(choices=[SimpleNamespace(
                    message=SimpleNamespace(content=json.dumps(packet)),
                    finish_reason='stop',
                )])

        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        result = analyze_floorplan(image_data_url(), client=client, model_name=FLOORPLAN_MODEL)
        self.assertEqual('Drawing Room', result.rooms[0].name)
        self.assertEqual(1, len(calls))
        request = calls[0]
        self.assertEqual('qwen/qwen3.8-27b', request['model'])
        self.assertEqual({'type': 'json_object'}, request['response_format'])
        self.assertEqual(FLOORPLAN_PROMPT, request['messages'][0]['content'])
        content = request['messages'][1]['content']
        self.assertEqual(['text', 'image_url'], [part['type'] for part in content])
        self.assertTrue(content[1]['image_url']['url'].startswith('data:image/png;base64,'))
        self.assertGreater(request['max_completion_tokens'], 1000)
        self.assertLessEqual(request['max_completion_tokens'], 16000)

    def test_completion_token_env_is_bounded(self):
        calls = []

        class Completions:
            def create(self, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(choices=[SimpleNamespace(
                    message=SimpleNamespace(content=json.dumps(sample_plan())),
                    finish_reason='stop',
                )])

        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        with patch.dict(os.environ, {'GROQ_FLOORPLAN_MAX_COMPLETION_TOKENS': '2500'}):
            analyze_floorplan(image_data_url(), client=client)
        self.assertEqual(2500, calls[0]['max_completion_tokens'])
        with patch.dict(os.environ, {'GROQ_FLOORPLAN_MAX_COMPLETION_TOKENS': '999999'}):
            analyze_floorplan(image_data_url(), client=client)
        self.assertEqual(floorplan.DEFAULT_MAX_COMPLETION_TOKENS, calls[1]['max_completion_tokens'])

    def test_invalid_images_rejected_before_provider_call(self):
        client = Mock()
        client.chat.completions.create.side_effect = AssertionError('Provider cannot be called')
        invalid = [
            'not-a-data-url',
            'data:image/gif;base64,' + base64.b64encode(b'GIF89a').decode(),
            'data:image/png;base64,@@@@',
            image_data_url(size=(32, 32)),
        ]
        for value in invalid:
            with self.subTest(value=value[:40]):
                with self.assertRaises(ValueError):
                    analyze_floorplan(value, client=client)
        client.chat.completions.create.assert_not_called()
        with patch.object(floorplan, 'MAX_IMAGE_BYTES', 100):
            with self.assertRaisesRegex(ValueError, '6 MB|bari'):
                analyze_floorplan(image_data_url(), client=client)

    def test_normalization_clips_boxes_and_repairs_references(self):
        raw = sample_plan()
        raw['rooms'] = [
            {
                'id': 'r1', 'name': '', 'type': 'dining room',
                'box': [0.7, 0.2, 0.301, 0.4],
                'written_size': {'width': 5, 'depth': 6, 'unit': 'meters'},
                'confidence': '0.75',
            },
            {
                'id': 'r2', 'name': 'Bedroom', 'type': 'bedroom',
                'box': [0.05, 0.65, 0.2, 0.2],
                'written_size': None, 'confidence': 0.8,
            },
        ]
        raw['doors'] = [
            {'room_id': 'r1', 'wall': 'south', 'pos': 1.2, 'connects_to': 'r9'},
            {'room_id': 'missing', 'wall': 'north', 'pos': 0.5, 'connects_to': None},
        ]
        raw['windows'] = [{'room_id': 'r2', 'wall': 'west', 'pos': -0.1}]
        payload = sanitize_floorplan_payload(raw)
        analysis = floorplan.FloorPlanAnalysis.model_validate(payload)
        self.assertEqual('Unlabeled room', analysis.rooms[0].name)
        self.assertEqual('other', analysis.rooms[0].type)
        self.assertEqual('m', analysis.rooms[0].written_size.unit)
        self.assertAlmostEqual(0.3, analysis.rooms[0].box[2], places=6)
        self.assertEqual(1, len(analysis.doors))
        self.assertEqual(1.0, analysis.doors[0].pos)
        self.assertIsNone(analysis.doors[0].connects_to)
        self.assertEqual(0.0, analysis.windows[0].pos)
        joined = ' '.join(analysis.warnings)
        self.assertIn('mapped to "other"', joined)
        self.assertIn('Skipped door', joined)
        self.assertIn('adjusted', joined)

    def test_pixel_scale_box_is_rejected_with_clear_message(self):
        class Completions:
            def create(self, **kwargs):
                raw = sample_plan()
                raw['rooms'][0]['box'] = [120, 200, 300, 400]
                return SimpleNamespace(choices=[SimpleNamespace(
                    message=SimpleNamespace(content=json.dumps(raw)),
                    finish_reason='stop',
                )])

        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        with self.assertRaisesRegex(ValueError, 'schema se match nahi kiya'):
            analyze_floorplan(image_data_url(), client=client)

    def test_invalid_or_truncated_provider_reply_not_retried(self):
        create = Mock()
        responses = [
            SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='{}'), finish_reason='length')]),
            SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='not json'), finish_reason='stop')]),
        ]
        create.side_effect = responses
        client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
        with self.assertRaisesRegex(ValueError, 'token limit'):
            analyze_floorplan(image_data_url(), client=client)
        with self.assertRaisesRegex(ValueError, 'valid floor plan JSON'):
            analyze_floorplan(image_data_url(), client=client)
        self.assertEqual(2, create.call_count)

    def test_json_content_parser_handles_fenced_and_extra_prose(self):
        self.assertEqual({'a': 1}, parse_json_content('```json\n{"a":1}\n```'))
        self.assertEqual({'a': 1}, parse_json_content('Result: {"a":1} done'))

    def test_missing_api_key_is_reported_for_valid_image(self):
        with patch.dict(os.environ, {'GROQ_API_KEY': ''}, clear=False):
            with self.assertRaisesRegex(ValueError, 'GROQ_API_KEY'):
                analyze_floorplan(image_data_url())


class FloorPlanJobTests(unittest.TestCase):

    def test_floorplan_job_saves_validated_json(self):
        import tempfile
        import server
        from floorplan import FloorPlanAnalysis
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(server, 'OUTPUT', Path(tmp)), patch.object(
                server, 'analyze_floorplan', return_value=FloorPlanAnalysis.model_validate(sample_plan())
            ) as analyze:
                job_id = 'fpjob'
                with server.LOCK:
                    server.JOBS[job_id] = {'id': job_id, 'kind': 'floorplan', 'status': 'queued', 'message': 'Queued', 'created': 0}
                try:
                    image = image_data_url()
                    server.run_job(job_id, 'floorplan', {'image': image})
                    job = server.JOBS[job_id]
                    self.assertEqual('complete', job['status'])
                    saved = json.loads((Path(tmp) / job_id / 'floorplan.json').read_text())
                    self.assertEqual(saved, job['packet'])
                    analyze.assert_called_once()
                    self.assertEqual(image, analyze.call_args.args[0])
                finally:
                    with server.LOCK:
                        server.JOBS.pop(job_id, None)


class FloorPlanSceneTests(unittest.TestCase):

    def test_printed_feet_sizes_and_footprint_convert_to_valid_scene(self):
        scene, warnings = scene_from_floorplan(multiroom_feet_plan())
        self.assertAlmostEqual(9.144, scene['width'])
        self.assertAlmostEqual(12.192, scene['depth'])
        rooms = {room['id']: room for room in scene['rooms']}
        # Box-authoritative room geometry (written_size is metadata only)
        self.assertAlmostEqual(0.21 * scene['width'], rooms['r1']['width'], places=4)
        self.assertAlmostEqual(0.22 * scene['depth'], rooms['r1']['depth'], places=4)
        self.assertAlmostEqual(0.14 * scene['width'], rooms['r2']['width'], places=4)
        self.assertAlmostEqual(0.15 * scene['depth'], rooms['r2']['depth'], places=4)
        self.assertAlmostEqual(0.11 * scene['width'], rooms['r1']['x'], places=4)
        self.assertAlmostEqual(0.18 * scene['depth'], scene['depth'] - rooms['r1']['y'] - rooms['r1']['depth'], places=4)
        self.assertTrue(any('Imported geometry needs attention:' in warning for warning in warnings))
        self.assertIsNotNone(Scene.model_validate(scene))

    def test_import_preserves_room_coordinates_sizes_and_extracted_openings(self):
        packet = sample_plan()
        packet['doors'] = [
            {'room_id': 'r1', 'wall': 'south', 'pos': 0.25, 'connects_to': None},
        ]
        packet['windows'] = [{'room_id': 'r1', 'wall': 'north', 'pos': 0.4}]
        scene, warnings = scene_from_floorplan(packet)
        # Box-authoritative geometry: [0.1, 0.2, 0.35, 0.4] on 10x12 m
        self.assertAlmostEqual(3.5, scene['rooms'][0]['width'])
        self.assertAlmostEqual(4.8, scene['rooms'][0]['depth'])
        self.assertAlmostEqual(1.0, scene['rooms'][0]['x'])
        self.assertAlmostEqual(4.8, scene['rooms'][0]['y'])
        self.assertEqual(2, len(scene['openings']))
        self.assertAlmostEqual(1.875, scene['openings'][0]['x'])
        self.assertAlmostEqual(2.4, scene['openings'][1]['x'])
        self.assertTrue(scene['openings'][0]['entrance'])

    def test_import_does_not_reposition_overlapping_rooms(self):
        packet = multiroom_feet_plan()
        packet['rooms'][1]['box'] = packet['rooms'][0]['box']
        packet['doors'] = []
        scene, warnings = scene_from_floorplan(packet)
        rooms = {room['id']: room for room in scene['rooms']}
        self.assertEqual(rooms['r1']['x'], rooms['r2']['x'])
        top_r1 = scene['depth'] - rooms['r1']['y'] - rooms['r1']['depth']
        top_r2 = scene['depth'] - rooms['r2']['y'] - rooms['r2']['depth']
        self.assertAlmostEqual(top_r1, top_r2)
        self.assertTrue(any('overlap' in warning.lower() for warning in warnings))

    def test_conversion_job_is_local_saves_scene_without_calling_llms(self):
        import tempfile
        import server
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(server, 'OUTPUT', Path(tmp)), \
                 patch.object(server, 'analyze_floorplan', side_effect=AssertionError('Qwen must not be called again')), \
                 patch.object(server, 'interpret', side_effect=AssertionError('gpt-oss must not be called')):
                job_id = 'fpscenejob'
                with server.LOCK:
                    server.JOBS[job_id] = {'id': job_id, 'kind': 'floorplan-scene', 'status': 'queued', 'message': 'Queued', 'created': 0}
                try:
                    server.run_job(job_id, 'floorplan-scene', {'packet': multiroom_feet_plan()})
                    job = server.JOBS[job_id]
                    self.assertEqual('complete', job['status'])
                    self.assertTrue(any('Imported geometry needs attention:' in item for item in job['warnings']))
                    self.assertEqual(job['scene'], json.loads((Path(tmp) / job_id / 'scene.json').read_text()))
                    self.assertIsInstance(job['warnings'], list)
                finally:
                    with server.LOCK:
                        server.JOBS.pop(job_id, None)


if __name__ == '__main__':
    unittest.main()
