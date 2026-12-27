import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from intent import BriefResponse, sanitize_brief_payload
from one_shot import design, interpret


class ClarificationQuestionTests(unittest.TestCase):
    def test_sanitizer_normalizes_width_and_depth_cards(self):
        payload = dict(
            message='Width aur depth bata dein.',
            ready=False,
            assumptions=[],
            unsupported=[],
            brief=None,
            questions=[
                dict(
                    id='width',
                    label='Building width',
                    question='Width?',
                    kind='number',
                    unit='metres',
                    options=[
                        dict(label='10 m', value=10, detail='Compact'),
                        dict(label='12 m', value=12, detail='Balanced', recommended=True),
                        dict(label='14 m', value=14),
                    ],
                ),
                dict(
                    id='depth',
                    label='Building depth',
                    question='Depth?',
                    kind='number',
                    unit='m',
                    options=[
                        dict(label='15 m', value='15', recommended=True),
                        dict(label='18 m', value='18'),
                    ],
                ),
            ],
        )
        reply = BriefResponse.model_validate(sanitize_brief_payload(payload))
        self.assertFalse(reply.ready)
        self.assertEqual([q.id for q in reply.questions], ['width', 'depth'])
        width = reply.questions[0]
        self.assertEqual(width.kind, 'number')
        self.assertEqual(width.unit, 'm')
        self.assertEqual(len(width.options), 3)
        self.assertEqual(width.options[0].label, '12 m')
        self.assertEqual(width.options[0].value, '12')
        self.assertTrue(width.options[0].recommended)
        self.assertEqual([o.recommended for o in width.options], [True, False, False])
        self.assertEqual(reply.questions[1].options[0].value, '15')

    def test_question_and_option_limits_and_recommended_default(self):
        options = [
            {'label': str(i) + ' m', 'value': i, 'unexpected': 'ignored'}
            for i in range(1, 6)
        ]
        questions = [
            {'id': 'same', 'label': f'Question {i}', 'kind': 'number', 'unit': 'm', 'options': options}
            for i in range(5)
        ]
        payload = dict(
            message='Kuch details?',
            ready=False,
            assumptions=[],
            unsupported=[],
            brief=None,
            questions=questions,
        )
        reply = BriefResponse.model_validate(sanitize_brief_payload(payload))
        self.assertEqual(len(reply.questions), 3)
        self.assertEqual(len({q.id for q in reply.questions}), 3)
        for question in reply.questions:
            self.assertEqual(len(question.options), 3)
            self.assertEqual([o.recommended for o in question.options], [True, False, False])

    def test_interpret_returns_structured_questions_without_extra_call(self):
        payload = dict(
            message='Building width aur depth bata dein.',
            ready=False,
            assumptions=[],
            unsupported=[],
            brief=None,
            questions=[
                dict(
                    id='width',
                    label='Building width',
                    kind='number',
                    unit='m',
                    options=[
                        dict(label='12 m', value='12', recommended=True),
                        dict(label='10 m', value='10'),
                        dict(label='14 m', value='14'),
                    ],
                ),
                dict(
                    id='depth',
                    label='Building depth',
                    kind='number',
                    unit='m',
                    options=[
                        dict(label='15 m', value='15', recommended=True),
                        dict(label='18 m', value='18'),
                    ],
                ),
            ],
        )
        calls = []

        class Completions:
            def create(self, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(
                    choices=[
                        SimpleNamespace(
                            message=SimpleNamespace(content=json.dumps(payload)),
                            finish_reason='stop',
                        )
                    ]
                )

        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        reply = interpret('Bright two-storey family home with courtyard', client=client)
        self.assertEqual(len(calls), 1)
        self.assertFalse(reply.ready)
        self.assertEqual([q.id for q in reply.questions], ['width', 'depth'])
        self.assertIn('questions', calls[0]['messages'][0]['content'])

    def test_interpret_adds_width_depth_fallback_without_extra_call(self):
        payload = dict(
            message='Kya aap building ki width aur depth (metres mein) bata sakte hain?',
            ready=False,
            assumptions=[],
            unsupported=[],
            brief=None,
            questions=[],
        )
        calls = []

        class Completions:
            def create(self, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(
                    choices=[
                        SimpleNamespace(
                            message=SimpleNamespace(content=json.dumps(payload)),
                            finish_reason='stop',
                        )
                    ]
                )

        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        reply = interpret('Design a bright two-storey family home with a courtyard', client=client)
        self.assertEqual(len(calls), 1)
        self.assertEqual([q.id for q in reply.questions], ['width', 'depth'])
        for question in reply.questions:
            self.assertEqual(question.kind, 'number')
            self.assertEqual(question.unit, 'm')
            self.assertEqual(len(question.options), 3)
            self.assertTrue(question.options[0].recommended)
            self.assertEqual([o.recommended for o in question.options], [True, False, False])

    def test_design_result_carries_questions_and_generic_fallback(self):
        payload = dict(
            message='Kya shared washroom master bedroom ke saath attached ho?',
            ready=False,
            assumptions=[],
            unsupported=[],
            brief=None,
            questions=[],
        )

        class Completions:
            def create(self, **kwargs):
                return SimpleNamespace(
                    choices=[
                        SimpleNamespace(
                            message=SimpleNamespace(content=json.dumps(payload)),
                            finish_reason='stop',
                        )
                    ]
                )

        client = SimpleNamespace(chat=SimpleNamespace(completions=Completions()))
        result = design('Make a family home', client=client)
        self.assertFalse(result.ready)
        self.assertEqual(len(result.questions), 1)
        question = result.questions[0]
        self.assertEqual(question.id, 'detail')
        self.assertEqual(question.kind, 'text')
        self.assertTrue(question.allow_custom)
        self.assertEqual(question.options, [])

    def test_interpret_job_returns_question_packet(self):
        from server import run_job

        reply = BriefResponse.model_validate(sanitize_brief_payload(dict(
            message='Width aur depth bata dein.',
            ready=False,
            assumptions=[],
            unsupported=[],
            brief=None,
            questions=[
                dict(
                    id='width',
                    label='Building width',
                    kind='number',
                    unit='m',
                    options=[
                        dict(label='12 m', value='12', recommended=True),
                        dict(label='10 m', value='10'),
                        dict(label='14 m', value='14'),
                    ],
                )
            ],
        )))
        jobs = {'clarification-test': {'id': 'clarification-test', 'status': 'queued'}}
        with tempfile.TemporaryDirectory() as output, \
                patch('server.OUTPUT', Path(output)), \
                patch('server.JOBS', jobs), \
                patch('server.interpret', return_value=reply) as provider:
            run_job('clarification-test', 'interpret', {'prompt': 'Design a family home'})
            provider.assert_called_once()
            self.assertEqual(jobs['clarification-test']['status'], 'needs_input')
            self.assertEqual(
                jobs['clarification-test']['packet']['questions'][0]['label'],
                'Building width',
            )
            stored = json.loads(Path(output, 'clarification-test', 'response.json').read_text())
            self.assertEqual(stored['questions'][0]['id'], 'width')


if __name__ == '__main__':
    unittest.main()
