"""One Groq intent request, followed by local geometry compilation. No AI retries."""
import json
import math
import os
from groq import Groq
from pydantic import ValidationError
from schema import Scene
from intent import BriefResponse, DesignResult, INTENT_PROMPT
from planner import compile_brief, summarize_scene, PlanningError

LANGUAGE_HINT = "Write the reply message in the same language as the user's requirements."


def positive_int_env(name, default, minimum=1):
    try:
        value = int(os.getenv(name, str(default)))
        return value if value >= minimum else default
    except (TypeError, ValueError):
        return default


def interpret(requirements, previous=None, redesign=False, api_key=None, model_name='openai/gpt-oss-20b', client=None, language_hint=None):
    """One provider call. Returns the validated semantic brief, never geometry."""
    if not api_key and client is None:
        raise ValueError('Parent project ki .env mein GROQ_API_KEY set karo.')
    instructions = INTENT_PROMPT + """
Schema: """ + json.dumps(BriefResponse.model_json_schema(), separators=(',', ':'))
    if language_hint:
        instructions += "\nLanguage: " + language_hint
    data = {'requirements': requirements, 'previous_scene_summary': summarize_scene(previous) if previous else None, 'different_layout_requested': redesign}
    messages = [{'role': 'system', 'content': instructions}, {'role': 'user', 'content': json.dumps(data, separators=(',', ':'))}]
    estimated_input = math.ceil(sum((len(m['content']) for m in messages)) / 3) + 200
    max_context = positive_int_env('GROQ_MAX_CONTEXT_TOKENS', 32000, 4000)
    max_completion = positive_int_env('GROQ_MAX_COMPLETION_TOKENS', 8000, 1000)
    limit = min(max_completion, max_context - estimated_input)
    if limit < 1000:
        raise ValueError('Brief is too long for the configured Groq token budget. Simplify the requirements or increase GROQ_MAX_CONTEXT_TOKENS. No API call was sent.')
    if client is None:
        client = Groq(api_key=api_key, timeout=120, max_retries=0)
    result = client.chat.completions.create(model=model_name, messages=messages, temperature=0.2, reasoning_effort='low', max_completion_tokens=limit, response_format={'type': 'json_object'})
    choice = result.choices[0]
    if choice.finish_reason != 'stop':
        if choice.finish_reason == 'length':
            raise ValueError('Groq ki response token limit par cut ho gayi. Brief ko aur compact karein ya GROQ_MAX_COMPLETION_TOKENS badhayein. No automatic retry was sent.')
        raise ValueError(f'AI response incomplete thi (finish_reason={choice.finish_reason}). No automatic retry was sent.')
    try:
        reply = BriefResponse.model_validate_json(choice.message.content or '')
    except ValidationError:
        raise ValueError('AI response schema incomplete tha. Dobara bhejein ya requirements chhota/saaf likhein. No automatic retry was sent.')
    if reply.ready and reply.brief is None:
        reply.ready = False
        reply.message = 'AI ne requirements samajh li hain lekin is baar mukammal design brief nahi diya. Dobara bhejein ya requirements thodi chhoti/saaf likhein.'
    if reply.ready and reply.brief is not None and previous and redesign and (reply.brief.action != 'palette') and (reply.brief.layout_variant == previous.get('layout_variant', 0)):
        reply.brief.layout_variant = (reply.brief.layout_variant + 1) % 10000
    return reply

def brief_from_reply(reply, previous=None):
    """Compile a confirmed semantic brief locally. No provider call is made."""
    if reply.brief is None:
        raise ValueError('The confirmed brief is missing.')
    return Scene.model_validate(compile_brief(reply.brief, previous))

def design(requirements, previous=None, redesign=False, api_key=None, model_name='openai/gpt-oss-20b', client=None, language_hint=None):
    reply = interpret(requirements, previous, redesign, api_key, model_name, client, language_hint)
    packet = DesignResult(message=reply.message, ready=reply.ready, assumptions=reply.assumptions, unsupported=reply.unsupported, brief=reply.brief, scene=None)
    if not reply.ready:
        return packet
    if reply.brief is None:
        raise ValueError('Groq marked the brief ready but omitted it. No retry was sent.')
    try:
        packet.scene = brief_from_reply(reply, previous)
    except PlanningError as exc:
        packet.ready = False
        packet.message = str(exc)
        return packet
    packet.assumptions.append('Exact geometry, circulation, wall openings and furniture placement calculated locally; no geometry-repair Groq call.')
    packet.assumptions.append('Room target areas are preferences; explicit minimum usable room widths/areas are enforced. Circulation may use multiple connected rectangles.')
    if reply.brief.storeys > 1:
        packet.assumptions.append('Aligned stairs and floor lobbies are added locally. Unspecified upper-floor programs repeat the ground-floor rooms.')
        packet.assumptions.append(f'Storey spacing: {packet.scene.storey_height:.2f} m including slab; insufficient provider spacing is increased locally to preserve ceiling clearance.')
    if packet.scene.site:
        packet.assumptions.append(f'Site envelope: {packet.scene.site.width:.1f} × {packet.scene.site.depth:.1f} m; {len(packet.scene.site.parking)} parking bays. Plot dimensions are calculated when unspecified.')
    return packet
