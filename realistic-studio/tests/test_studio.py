import copy
import hashlib
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import ROOT, checked_scene, checked_edits, run_job
from geometry import validate
from one_shot import design, interpret, ProviderSchemaError
from intent import BriefResponse, DesignBrief
DEMO = json.loads((ROOT / 'assets/demo.json').read_text())

class LayoutTests(unittest.TestCase):

    def test_new_interpret_job_assigns_stable_non_default_layout_variant(self):
        brief_data = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        reply = BriefResponse(message='Ready', ready=True, brief=DesignBrief.model_validate(brief_data))
        job_id = 'variant-assignment-test'
        jobs = {job_id: {'id': job_id, 'status': 'queued'}}
        with tempfile.TemporaryDirectory() as output, \
                patch('server.OUTPUT', Path(output)), \
                patch('server.JOBS', jobs), \
                patch('server.interpret', return_value=reply):
            run_job(job_id, 'interpret', {'prompt': 'Two bedroom house'})
            expected = 1 + int(hashlib.sha256(job_id.encode()).hexdigest()[:8], 16) % 9999
            self.assertEqual(expected, jobs[job_id]['packet']['brief']['layout_variant'])
            self.assertEqual(expected, json.loads((Path(output) / job_id / 'brief.json').read_text())['layout_variant'])

    def test_demo_has_real_connectivity_and_valid_furniture(self):
        scene = checked_scene(DEMO)
        self.assertEqual(7, len(scene['rooms']))
        self.assertEqual([], validate(scene))

    def test_plan_brief_returns_editable_scene_without_blender(self):
        brief = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        jobs = {'floorplan-test': {'id': 'floorplan-test', 'status': 'queued'}}
        with tempfile.TemporaryDirectory() as output, \
                patch('server.OUTPUT', Path(output)), \
                patch('server.JOBS', jobs), \
                patch('server.shutil.which', side_effect=AssertionError('Floor-map planning must not require Blender')):
            run_job('floorplan-test', 'plan-brief', {'brief': brief})

            self.assertEqual('complete', jobs['floorplan-test']['status'])
            self.assertEqual([], validate(jobs['floorplan-test']['scene']))
            self.assertTrue((Path(output) / 'floorplan-test' / 'scene.json').is_file())

    def test_overlap_and_unreachable_room_block_generation(self):
        bad = copy.deepcopy(DEMO)
        bad['rooms'][0]['x'] = 3.0
        with self.assertRaisesRegex(ValueError, 'overlaps'):
            checked_scene(bad)
        bad = copy.deepcopy(DEMO)
        bad['openings'] = [o for o in bad['openings'] if o['id'] != 'd5']
        with self.assertRaisesRegex(ValueError, 'unreachable'):
            checked_scene(bad)

    def test_invalid_material_and_nonfinite_transforms_rejected(self):
        for edits in ({'a': {'position': [0, float('nan'), 0]}}, {'a': {'scale': [1, -1, 1]}}, {'a': {'color': 'javascript:alert(1)'}}):
            with self.assertRaises(ValueError):
                checked_edits(edits)
        self.assertEqual({'bed': {'position': [1, 2, 3], 'color': '#abcdef'}}, checked_edits({'bed': {'position': [1, 2, 3], 'color': '#abcdef'}}))

    def test_one_provider_request_returns_full_dynamic_scene(self):
        brief = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        packet = {'message': 'Ready', 'ready': True, 'assumptions': [], 'unsupported': [], 'brief': brief}
        calls = []

        class Completions:

            def create(self, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(packet)), finish_reason='stop')])
        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        result = design('A furnished bungalow', client=client)
        self.assertEqual(1, len(calls))
        self.assertEqual(14, result.scene.width)
        self.assertEqual([], validate(result.scene.model_dump()))
        self.assertLessEqual(calls[0]['max_completion_tokens'], 4000)
        self.assertGreater(calls[0]['max_completion_tokens'], 1000)
        self.assertNotIn('openings', calls[0]['messages'][1]['content'])
        self.assertIn('A furnished bungalow', calls[0]['messages'][1]['content'])
        self.assertIn('Bathrooms are shared by default', calls[0]['messages'][0]['content'])

    def test_provider_desk_alias_generates_scene_in_one_call(self):
        from unittest.mock import Mock
        brief = json.loads((ROOT / 'assets/four-storey-brief.json').read_text())
        office = next(r for r in brief['rooms'] if r['kind'] == 'office')
        office['furniture'] = ['desk', 'office chair']
        packet = dict(message='Ready', ready=True, assumptions=[], unsupported=[], brief=brief)
        create = Mock(return_value=SimpleNamespace(choices=[SimpleNamespace(
            message=SimpleNamespace(content=json.dumps(packet)), finish_reason='stop')]))
        client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
        result = design('Four floors with an office desk', client=client)
        self.assertTrue(result.ready, result.message)
        self.assertEqual(1, create.call_count)
        self.assertEqual([], validate(result.scene.model_dump()))
        kinds = {f.kind for f in result.scene.furniture if f.room_id == office['id']}
        self.assertEqual({'table', 'chair'}, kinds)

    def test_provider_short_storey_height_is_fixed_in_one_call(self):
        from unittest.mock import Mock
        brief = json.loads((ROOT / 'assets/four-storey-brief.json').read_text())
        brief.update(ceiling_height=3.2, storey_height=3.2)
        packet = dict(message='Ready', ready=True, assumptions=[], unsupported=[], brief=brief)
        create = Mock(return_value=SimpleNamespace(choices=[SimpleNamespace(
            message=SimpleNamespace(content=json.dumps(packet)), finish_reason='stop')]))
        client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
        result = design('Four floors', client=client)
        self.assertTrue(result.ready, result.message)
        self.assertEqual(1, create.call_count)
        self.assertAlmostEqual(3.45, result.scene.storey_height)
        self.assertEqual([], validate(result.scene.model_dump()))
        for floor in result.scene.upper_floors:
            self.assertAlmostEqual(floor.level * 3.45, floor.elevation)

    def test_sufficient_or_unspecified_storey_height_is_preserved(self):
        from intent import DesignBrief
        brief = json.loads((ROOT / 'assets/four-storey-brief.json').read_text())
        for height in (None, 3.8):
            brief.update(ceiling_height=3.2, storey_height=height)
            self.assertEqual(height, DesignBrief.model_validate(brief).storey_height)

    def test_furniture_aliases_normalize_without_hiding_unknown_types(self):
        from intent import RoomIntent
        from pydantic import ValidationError
        room = dict(id='office', name='Office', kind='office', target_area=20.0)
        parsed = RoomIntent(**room, furniture=[' Desk ', 'Office-Chair', 'wash basin'])
        self.assertEqual(['table', 'chair', 'basin'], parsed.furniture)
        with self.assertRaises(ValidationError):
            RoomIntent(**room, furniture=['unsupported_magic_machine'])

    def test_truncated_provider_response_is_not_retried(self):
        calls = []

        class Completions:

            def create(self, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content='{}'), finish_reason='length')])
        with self.assertRaisesRegex(ValueError, 'token limit'):
            design('A bungalow', client=SimpleNamespace(chat=SimpleNamespace(completions=Completions())))
        self.assertEqual(1, len(calls))

class ExportTests(unittest.TestCase):

    @staticmethod
    def glb(mode):
        file = ROOT / 'output/example' / f'{mode}.glb'
        if not file.exists():
            raise unittest.SkipTest('Build example GLBs first')
        raw = file.read_bytes()
        assert struct.unpack_from('<4sII', raw) == (b'glTF', 2, len(raw))
        length = struct.unpack_from('<I', raw, 12)[0]
        return json.loads(raw[20:20 + length])

    def test_three_views_have_pbr_textures_and_stable_entity_ids(self):
        views = {mode: self.glb(mode) for mode in ('exterior', 'interior', 'cutaway')}
        for mode, g in views.items():
            ids = [n.get('extras', {}).get('entity') for n in g['nodes'] if n.get('extras', {}).get('entity')]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertIn('furniture:bedA', ids)
            self.assertTrue(any(('normalTexture' in m for m in g['materials'])))
            self.assertGreater(len(g['images']), 5)
            self.assertEqual(mode == 'exterior', any((k.startswith('roof:') for k in ids)))

    def test_parenting_preserves_architectural_coordinates(self):
        g = self.glb('exterior')
        roots = {n.get('extras', {}).get('entity'): n for n in g['nodes']}
        bed = roots['furniture:bedA']
        for actual, expected in zip(bed['translation'], [1.6, 0.22, -6.7]):
            self.assertAlmostEqual(actual, expected, places=5)
        # Children must be local offsets, not the original global position again.
        for child in bed['children']:
            values = g['nodes'][child].get('translation', [0, 0, 0])
            self.assertLess(max((abs(v) for v in values)), 2)
        floor = roots['floor:living']
        self.assertEqual([2, 0, -2.5], floor['translation'])

class InterpretTests(unittest.TestCase):

    def test_interpret_returns_brief_without_geometry_or_blender(self):
        brief = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        packet = {'message': 'samajh gaya', 'ready': True, 'assumptions': [], 'unsupported': [], 'brief': brief}
        calls = []

        class Completions:

            def create(self, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(packet)), finish_reason='stop')])
        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        reply = interpret('brief', client=client, language_hint='mirror the user language')
        self.assertEqual(1, len(calls))
        self.assertTrue(reply.ready)
        self.assertEqual(14, reply.brief.width)
        self.assertFalse(hasattr(reply, 'scene'))
        self.assertIn('mirror the user language', calls[0]['messages'][0]['content'])

    def _reply(self, packet):
        class Completions:

            def create(self, **kwargs):
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(packet)), finish_reason='stop')])
        return interpret('brief', client=SimpleNamespace(chat=SimpleNamespace(completions=Completions())))

    def test_interpret_tolerates_omitted_optional_keys(self):
        brief = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        reply = self._reply({'message': 'ok', 'ready': True, 'brief': brief})
        self.assertTrue(reply.ready)
        self.assertEqual([], reply.unsupported)
        self.assertEqual([], reply.assumptions)
        self.assertEqual(14, reply.brief.width)

    def test_interpret_repairs_common_provider_schema_slips(self):
        brief = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        brief.update(shape='rectangular', action='new design', entrance='center', unexpected_top='x')
        brief['rooms'][0].update(
            kind='Living Room', zone='front',
            furniture=['storage shelves', 'countertop', 'appliances', 'sink', 'Sofa', 'magic_robot'],
            extra='drop',
        )
        brief['rooms'][0]['furniture'].append('Unknown Thing')
        brief['rooms'][0]['floor_color'] = {**brief['rooms'][0].get('floor_color', {'r': .5, 'g': .5, 'b': .5}), 'hue': 3}
        brief['materials'] = {'stone': {'finish': 'marble', 'extra': True, 'color': {'r': .5, 'g': .5, 'b': .5, 'alpha': 1}}}
        packet = {'message': 'theek', 'ready': True, 'brief': brief, 'scene': {'bad': True}, 'extra': 1}
        reply = self._reply(packet)
        self.assertTrue(reply.ready)
        self.assertEqual('rectangle', reply.brief.shape)
        self.assertEqual('new', reply.brief.action)
        self.assertEqual('front-center', reply.brief.entrance)
        room = next(room for room in reply.brief.rooms if room.id == brief['rooms'][0]['id'])
        self.assertEqual('living', room.kind)
        self.assertEqual(['wardrobe', 'kitchen', 'basin', 'sofa'], room.furniture)

    def test_interpret_repairs_wood_finish_and_compact_room_kinds(self):
        brief = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        brief['materials'] = {
            'floor': {'finish': 'wood', 'color': {'r': .75, 'g': .65, 'b': .48}},
            'wall': {'finish': 'paint'},
        }
        brief['rooms'][0]['kind'] = 'lounge'
        brief['rooms'][3]['kind'] = 'drawingroom'
        brief['rooms'][4]['kind'] = 'store'
        packet = {
            'message': 'Roman Urdu mein design brief tayar kiya gaya hai.',
            'ready': True,
            'assumptions': ['ok', '', '   '],
            'unsupported': [],
            'brief': brief,
        }
        reply = self._reply(packet)
        self.assertTrue(reply.ready)
        self.assertEqual('oak', reply.brief.materials.floor.finish)
        self.assertEqual('plaster', reply.brief.materials.wall.finish)
        kinds = {room.id: room.kind for room in reply.brief.rooms}
        self.assertEqual('living', kinds['bed1'])
        self.assertEqual('living', kinds['living'])
        self.assertEqual('storage', kinds['kitchen'])
        self.assertEqual(['ok'], reply.assumptions)

    def test_provider_array_wrapper_recovers_brief_object(self):
        brief = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        kitchen = next(room for room in brief['rooms'] if room['kind'] == 'kitchen')
        kitchen['attached_to'] = 'living'
        packet = {'message': 'Ready', 'ready': True, 'assumptions': [], 'unsupported': [], 'brief': brief}
        content = json.dumps([packet, 'questions', ':', []])
        calls = []

        class Completions:

            def create(self, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content), finish_reason='stop')])
        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        result = design('A furnished bungalow', client=client)
        self.assertTrue(result.ready, result.message)
        self.assertEqual(1, len(calls))
        self.assertIsNotNone(result.scene)
        self.assertEqual([], validate(result.scene.model_dump()))
        self.assertIsNone(next(room for room in result.brief.rooms if room.kind == 'kitchen').attached_to)

    def test_minute_rate_limit_waits_and_retries_once(self):
        brief = json.loads((ROOT / 'assets/l-courtyard-brief.json').read_text())
        packet = {'message': 'Ready', 'ready': True, 'assumptions': [], 'unsupported': [], 'brief': brief}
        content = json.dumps(packet)
        calls = []

        class FakeRateLimit(Exception):
            def __init__(self):
                self.response = SimpleNamespace(headers={
                    'retry-after': '2',
                    'x-ratelimit-remaining-tokens': '5306',
                    'x-ratelimit-reset-tokens': '20.205s',
                    'x-ratelimit-remaining-requests': '98',
                    'x-ratelimit-reset-requests': '28m48s',
                })

        class Completions:

            def create(self, **kwargs):
                calls.append(kwargs)
                if len(calls) == 1:
                    raise FakeRateLimit()
                return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content), finish_reason='stop')])
        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        with patch('one_shot.RateLimitError', FakeRateLimit), patch('one_shot.time.sleep') as sleep:
            result = design('A furnished bungalow', client=client)
        self.assertTrue(result.ready, result.message)
        self.assertEqual(2, len(calls))
        sleep.assert_called_once()
        self.assertGreater(sleep.call_args.args[0], 20)
        self.assertLessEqual(sleep.call_args.args[0], 25)

    def test_schema_failure_saves_raw_response_and_reports_field(self):
        job_id = 'schema-failure-test'
        jobs = {job_id: {'id': job_id, 'status': 'queued'}}
        error = ProviderSchemaError(
            'AI response schema incomplete tha (brief.rooms.0.furniture: bad). No automatic retry was sent.',
            raw_content='{"bad": "json"',
        )
        with tempfile.TemporaryDirectory() as output, \
                patch('server.OUTPUT', Path(output)), \
                patch('server.JOBS', jobs), \
                patch('server.interpret', side_effect=error):
            run_job(job_id, 'interpret', {'prompt': 'x'})
            self.assertEqual('failed', jobs[job_id]['status'])
            self.assertIn('brief.rooms.0.furniture', jobs[job_id]['message'])
            self.assertEqual('{"bad": "json"', (Path(output) / job_id / 'response.raw.txt').read_text())

    def test_interpret_reports_missing_brief_without_crashing(self):
        reply = self._reply({'message': 'Design ready. All requirements explicitly defined here.', 'ready': True, 'assumptions': []})
        self.assertFalse(reply.ready)
        self.assertIsNone(reply.brief)
        self.assertIn('brief', reply.message)
if __name__ == '__main__':
    unittest.main()
