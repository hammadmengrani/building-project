"""Local architectural studio. Keys and Blender processes stay on the server."""
import argparse
import copy
import hashlib
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
from dotenv import load_dotenv
from schema import Scene
from geometry import validate
from one_shot import design, interpret
from intent import DesignBrief
from building_plan import suggest_feasible_envelope
from planner import compile_brief
from floorplan import analyze_floorplan
from floorplan_scene import scene_from_floorplan
from floorplan_raster import analyze_raster_floorplan
from provider_errors import rate_limit_message
from db import DatabaseError, init_db
import auth
import projects
ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT.parent / '.env')
load_dotenv(ROOT / '.env', override=True)
OUTPUT = ROOT / 'output'
OUTPUT.mkdir(exist_ok=True)
JOBS = {}
LOCK = threading.Lock()
WORKER = threading.Semaphore(1)
TOKEN = secrets.token_urlsafe(32)

def checked_scene(data):
    scene = Scene.model_validate(data).model_dump()
    errors = validate(scene)
    if errors:
        raise ValueError("""Layout validation failed:
""" + """
""".join(errors))
    return scene

def checked_edits(data):
    if not isinstance(data, dict) or len(data) > 2000:
        raise ValueError('Invalid object edits')
    import math
    result = {}
    for key, edit in data.items():
        if not isinstance(key, str) or len(key) > 180 or (not isinstance(edit, dict)):
            raise ValueError('Invalid edit ID')
        item = {}
        for field in ('position', 'rotation', 'scale'):
            values = edit.get(field)
            if values is None:
                continue
            if not isinstance(values, list) or len(values) != 3 or any((type(v) not in (int, float) or not math.isfinite(v) for v in values)):
                raise ValueError('Invalid transform')
            if field == 'scale' and any((v < 0.05 or v > 20 for v in values)):
                raise ValueError('Scale must be .05–20')
            if field != 'scale' and any((abs(v) > 500 for v in values)):
                raise ValueError('Transform out of bounds')
            item[field] = values
        if 'color' in edit:
            if not isinstance(edit['color'], str) or not re.fullmatch('#[0-9a-fA-F]{6}', edit['color']):
                raise ValueError('Invalid material color')
            item['color'] = edit['color']
        result[key] = item
    return result

def job_update(job_id, **kwargs):
    with LOCK:
        JOBS[job_id].update(kwargs)


def _job_layout_variant(job_id):
    return 1 + int(hashlib.sha256(job_id.encode()).hexdigest()[:8], 16) % 9999


def run_job(job_id, kind, payload):
    folder = OUTPUT / job_id
    folder.mkdir()
    packet = None
    try:
        with WORKER:
            if kind in ('design', 'interpret'):
                job_update(job_id, status='running', message='AI is reading your brief…')
                prompt = payload.get('prompt', '').strip()
                if not prompt or len(prompt) > 10000:
                    raise ValueError('Enter a brief between 1 and 10,000 characters.')
                previous = payload.get('previous')
                if previous is not None:
                    # A failed layout may be explicitly submitted for repair.
                    previous = Scene.model_validate(previous).model_dump()
                language_hint = payload.get('language_hint')
                if kind == 'interpret':
                    reply = interpret(prompt, previous, bool(previous), os.getenv('GROQ_API_KEY'), os.getenv('GROQ_MODEL', 'openai/gpt-oss-20b'), language_hint=language_hint)
                    if reply.ready and reply.brief and previous is None and reply.brief.action != 'palette':
                        reply.brief.layout_variant = _job_layout_variant(job_id)
                    packet = reply.model_dump()
                    (folder / 'response.json').write_text(json.dumps(packet, indent=2))
                    if not reply.ready or reply.brief is None:
                        job_update(job_id, status='needs_input', message=reply.message, packet=packet)
                        return
                    (folder / 'brief.json').write_text(json.dumps(packet['brief'], indent=2))
                    job_update(job_id, status='complete', message=reply.message, packet=packet)
                    return
                reply = design(
                    prompt, previous, bool(previous), os.getenv('GROQ_API_KEY'),
                    os.getenv('GROQ_MODEL', 'openai/gpt-oss-20b'),
                    language_hint=language_hint,
                    layout_variant=_job_layout_variant(job_id) if previous is None else None,
                )
                packet = reply.model_dump()
                (folder / 'response.json').write_text(json.dumps(packet, indent=2))
                if not reply.ready or reply.scene is None:
                    job_update(job_id, status='needs_input', message=reply.message, packet=packet)
                    return
                scene = checked_scene(packet['scene'])
            elif kind == 'floorplan':
                raster = payload.get('raster')
                if isinstance(raster, dict):
                    job_update(job_id, status='running', message='Raster2Seq geometry aur OCR labels match kiye ja rahe hain…')
                    analysis = analyze_raster_floorplan(
                        raster,
                        note=payload.get('note'),
                        api_key=os.getenv('GROQ_API_KEY'),
                        debug_dir=folder,
                    )
                else:
                    job_update(job_id, status='running', message='Floor plan image se rooms aur openings extract ho rahe hain…')
                    analysis = analyze_floorplan(payload.get('image'), os.getenv('GROQ_API_KEY'))
                packet = analysis.model_dump(mode='json')
                (folder / 'floorplan.json').write_text(json.dumps(packet, indent=2))
                job_update(job_id, status='complete', message='Floor plan analyzed', packet=packet, warnings=packet.get('warnings', []))
                return
            elif kind == 'raster2seq':
                from raster2seq_processor import run_pipeline as run_r2s
                use_docker = bool(payload.get('use_docker', False))
                pw = float(payload.get('plot_width_ft', 33.0))
                pl = float(payload.get('plot_length_ft', 40.0))
                job_update(job_id, status='running', message='Raster2Seq pipeline chal raha hai… terminal logs dekhein.')
                result = run_r2s(
                    image_data_url=payload.get('image'),
                    plot_width_ft=pw,
                    plot_length_ft=pl,
                    use_docker=use_docker,
                )
                (folder / 'raster2seq-architectural.json').write_text(json.dumps(result, indent=2))
                job_update(
                    job_id,
                    status='complete',
                    message=(
                        f"Raster2Seq complete: {len(result['rooms'])} spaces, "
                        f"{len(result['doors'])} doors, {len(result['windows'])} windows, "
                        f"{len((result.get('ocr') or {}).get('words', []))} OCR words"
                    ),
                    packet=result,
                    warnings=result.get('warnings', []),
                )
                return
            elif kind == 'floorplan-scene':
                job_update(job_id, status='running', message='Extracted coordinates ko 2D map mein dikhaya ja raha hai…')
                scene, warnings = scene_from_floorplan(payload.get('packet'))
                (folder / 'scene.json').write_text(json.dumps(scene, indent=2))
                job_update(job_id, status='complete', message='Floor map ready', scene=scene, warnings=warnings)
                return
            elif kind == 'suggest-layout':
                job_update(job_id, status='running', message='Local planner verified layout option dhoondh raha hai…')
                previous = payload.get('previous')
                if previous is not None:
                    previous = Scene.model_validate(previous).model_dump()
                brief = DesignBrief.model_validate(payload.get('brief'))
                suggestion = suggest_feasible_envelope(brief, previous)
                if suggestion is None:
                    max_width = 60.0
                    max_depth = 60.0
                    job_update(
                        job_id,
                        status='needs_input',
                        message=(
                            f"Local planner ne supported maximum {max_width:.1f} × {max_depth:.1f} m "
                            'envelope tak search kiya, magar in constraints ke saath koi validated layout nahi mila. '
                            'Isliye safe width/depth recommendation calculate nahi ki ja sakti; requirements change nahi ki gayi.'
                        ),
                    )
                    return
                suggested_brief = suggestion['brief']
                if suggestion['kind'] == 'current':
                    message = (
                        f"Recommended building footprint: current {suggestion['width']:.1f} × "
                        f"{suggestion['depth']:.1f} m. Local planner ne is exact brief ko validate kiya; "
                        'dimensions barhane ki zaroorat nahi.'
                    )
                elif suggestion['kind'] == 'plot':
                    message = (
                        f"Building {suggestion['width']:.1f} × {suggestion['depth']:.1f} m aur tamam rooms same rakhe hain. "
                        f"Local planner ne requested outdoor features ke liye {suggestion['plot_width']:.1f} × "
                        f"{suggestion['plot_depth']:.1f} m plot par valid site layout verify kiya."
                    )
                else:
                    width_delta = suggestion['width'] - brief.width
                    depth_delta = suggestion['depth'] - brief.depth
                    message = (
                        f"Recommended building footprint: {suggestion['width']:.1f} × {suggestion['depth']:.1f} m "
                        f"(current {brief.width:.1f} × {brief.depth:.1f} m; "
                        f"width +{width_delta:.1f} m, depth +{depth_delta:.1f} m). "
                        'Local planner ne is size par complete scene validate kiya; room and site requirements preserve hain.'
                    )
                    if suggestion['plot_width'] is not None and (
                        suggestion['plot_width'] != brief.site.width or suggestion['plot_depth'] != brief.site.depth
                    ):
                        message += (
                            f" Plot ko {suggestion['plot_width']:.1f} × "
                            f"{suggestion['plot_depth']:.1f} m tak barhaya."
                        )
                packet = {
                    'message': message,
                    'brief': suggested_brief.model_dump(mode='json'),
                    'suggestion_kind': suggestion['kind'],
                }
                job_update(job_id, status='complete', message=packet['message'], packet=packet)
                return
            elif kind == 'plan-brief':
                job_update(job_id, status='running', message='2D floor map tayyar ho raha hai…')
                previous = payload.get('previous')
                if previous is not None:
                    previous = Scene.model_validate(previous).model_dump()
                brief = DesignBrief.model_validate(payload.get('brief'))
                (folder / 'brief.json').write_text(json.dumps(brief.model_dump(mode='json'), indent=2))
                scene = checked_scene(compile_brief(brief, previous))
                (folder / 'scene.json').write_text(json.dumps(scene, indent=2))
                job_update(job_id, status='complete', message='Floor map ready', scene=scene)
                return
            elif kind == 'build-brief':
                job_update(job_id, status='running', message='Building your confirmed design…')
                previous = payload.get('previous')
                if previous is not None:
                    previous = Scene.model_validate(previous).model_dump()
                brief = DesignBrief.model_validate(payload.get('brief'))
                (folder / 'brief.json').write_text(json.dumps(brief.model_dump(mode='json'), indent=2))
                scene = checked_scene(compile_brief(brief, previous))
            else:
                job_update(job_id, status='running', message='Blender is preparing the scene…')
                scene = checked_scene(payload.get('scene'))
                packet = None
            edits = checked_edits(payload.get('edits', {}))
            (folder / 'scene.json').write_text(json.dumps(scene, indent=2))
            (folder / 'edits.json').write_text(json.dumps(edits, indent=2))
            blender = shutil.which('blender')
            if not blender:
                raise ValueError('Blender is not installed or is not on PATH.')
            command = [blender, '--background', '--factory-startup', '--threads', '6', '--python-exit-code', '1', '--python', str(ROOT / 'scripts' / 'building.py'), '--', '--scene', str(folder / 'scene.json'), '--out', str(folder), '--edits', str(folder / 'edits.json')]
            if kind == 'render':
                command.extend(['--render', '--view', payload.get('view', 'exterior') if payload.get('view') in ('exterior', 'interior', 'cutaway') else 'exterior'])
                presentation = payload.get('presentation', {})
                if presentation:
                    import math
                    for field in ('camera', 'target', 'sun'):
                        values = presentation.get(field)
                        if not isinstance(values, list) or len(values) != 3 or any((type(v) not in (int, float) or not math.isfinite(v) or abs(v) > 1000 for v in values)):
                            raise ValueError('Invalid presentation camera or light')
                    exposure = presentation.get('exposure', 1)
                    if type(exposure) not in (float, int) or not 0.1 <= exposure <= 3:
                        raise ValueError('Invalid exposure')
                    (folder / 'presentation.json').write_text(json.dumps(presentation))
                    command.extend(['--presentation', str(folder / 'presentation.json')])
            job_update(job_id, message='Cycles rendering final image…' if kind == 'render' else 'Local layout validated. Building materials and three views…')
            with (folder / 'blender.log').open('w') as log:
                result = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=1200 if kind == 'render' else max(360, scene.get('storeys',1)*120))
            if result.returncode:
                raise ValueError('Blender failed. See this job’s blender.log for details.')
            job_update(job_id, status='complete', message='Scene ready', scene=scene, edits=edits, packet=packet, model=f'/output/{job_id}/exterior.glb', render=f'/output/{job_id}/render.png' if kind == 'render' else None)
    except Exception as exc:
        # Provider errors may include request details; do not return SDK dumps or secrets.
        raw_content = getattr(exc, 'raw_content', None)
        if isinstance(raw_content, str):
            try:
                (folder / 'response.raw.txt').write_text(raw_content)
            except OSError:
                pass
        name = type(exc).__name__
        if name == 'RateLimitError':
            message = rate_limit_message(exc, retried=bool(getattr(exc, 'studio_retried', False)))
        elif name in ('APIConnectionError', 'APIStatusError', 'AuthenticationError'):
            message = {'APIConnectionError': 'Could not connect to Groq. No automatic retry was sent.', 'AuthenticationError': 'Groq API key was rejected. Check the parent .env.', 'APIStatusError': 'Groq request failed. Check model access and account status.'}[name]
        else:
            message = str(exc)[:5000]
        job_update(job_id, status='failed', message=message, packet=packet)

class Handler(BaseHTTPRequestHandler):

    def session_token(self):
        # The website sends a cookie; the phone app sends a Bearer header.
        scheme, _, bearer = self.headers.get('Authorization', '').partition(' ')
        if scheme == 'Bearer' and bearer:
            return bearer
        for part in self.headers.get('Cookie', '').split(';'):
            name, _, value = part.strip().partition('=')
            if name == 'studio_session':
                return value
        return ''

    def auth_request(self, path, payload=None):
        """Handle /api/auth/*. Browsers get an HttpOnly cookie; only the phone app is given the token itself."""
        try:
            if path == '/api/auth/me' and payload is None:
                return self.send_json({'user': auth.user_for_token(self.session_token())})
            if path in ('/api/auth/signup', '/api/auth/login') and payload is not None:
                action = auth.signup if path.endswith('signup') else auth.login
                user, token = action(payload.get('email'), payload.get('password'))
                if payload.get('client') == 'mobile':
                    return self.send_json({'user': user, 'session': token})
                return self.send_json({'user': user}, cookie=(token, auth.SESSION_SECONDS))
            if path == '/api/auth/logout' and payload is not None:
                auth.logout(self.session_token())
                return self.send_json({'user': None}, cookie=('', 0))
            return self.send_error(404)
        except auth.AuthError as exc:
            return self.send_json({'message': str(exc)}, exc.status)
        except (RuntimeError, DatabaseError):
            return self.send_json({'message': 'Database se connection nahi ho saka. PostgreSQL aur .env check karein.'}, 503)

    def project_request(self, path, payload=None):
        """Handle /api/projects for the logged-in user."""
        try:
            user_id = auth.user_id_for_token(self.session_token())
            if payload is None:
                if path == '/api/projects':
                    return self.send_json(projects.list_projects(user_id))
                return self.send_json(projects.get_project(user_id, path.rsplit('/', 1)[-1]))
            if path == '/api/projects':
                saved = projects.save_project(
                    user_id, checked_scene(payload.get('scene')), checked_edits(payload.get('edits', {})),
                    name=payload.get('name'), prompt=payload.get('prompt', ''), project_id=payload.get('id'))
                return self.send_json(saved)
            if path == '/api/projects/delete':
                projects.delete_project(user_id, payload.get('id'))
                return self.send_json({'deleted': True})
            return self.send_error(404)
        except (auth.AuthError, projects.ProjectError) as exc:
            return self.send_json({'message': str(exc)}, exc.status)
        except (ValueError, TypeError, KeyError) as exc:
            return self.send_json({'message': str(exc)[:5000]}, 400)
        except (RuntimeError, DatabaseError):
            return self.send_json({'message': 'Database se connection nahi ho saka. PostgreSQL aur .env check karein.'}, 503)

    def send_json(self, data, status=200, cookie=None):
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        if cookie:
            self.send_header('Set-Cookie', f'studio_session={cookie[0]}; Max-Age={cookie[1]}; Path=/; HttpOnly; SameSite=Lax')
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        path = urlparse(self.path).path
        if path.startswith('/api/auth/'):
            return self.auth_request(path)
        if path == '/api/projects' or path.startswith('/api/projects/'):
            return self.project_request(path)
        if path == '/api/config':
            return self.send_json({'token': TOKEN, 'groq': bool(os.getenv('GROQ_API_KEY')), 'blender': bool(shutil.which('blender')), 'docker': bool(shutil.which('docker')), 'model': os.getenv('GROQ_MODEL', 'openai/gpt-oss-20b'), 'api_version': 7, 'features': ['interpret', 'build-brief', 'plan-brief', 'validate-scene', 'suggest-layout', 'floorplan', 'floorplan-raster', 'boq', 'raster2seq']})
        if path.startswith('/api/jobs/'):
            with LOCK:
                job = copy.deepcopy(JOBS.get(path.rsplit('/', 1)[-1]))
            return self.send_json(job or {'message': 'Job not found'}, 200 if job else 404)
        if path == '/api/examples/four-storey':
            sample = checked_scene(json.loads((ROOT / 'assets' / 'four-storey-scene.json').read_text()))
            ready = all((OUTPUT / 'four-storey-check' / (mode + '.glb')).exists() for mode in ('exterior','interior','cutaway'))
            return self.send_json({'scene': sample, 'model_base': '/output/four-storey-check' if ready else None})
        if path == '/api/demo':
            return self.send_json(json.loads((ROOT / 'assets' / 'demo.json').read_text()))
        if path.startswith('/output/'):
            base = OUTPUT
            relative = path[len('/output/'):]
        else:
            base = ROOT / 'static'
            relative = path.lstrip('/') or 'index.html'
        file = (base / relative).resolve()
        if not file.is_relative_to(base.resolve()) or not file.is_file():
            return self.send_error(404)
        raw = file.read_bytes()
        self.send_response(200)
        content_type = {'.js': 'text/javascript', '.glb': 'model/gltf-binary'}.get(file.suffix) or mimetypes.guess_type(str(file))[0] or 'application/octet-stream'
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        if self.headers.get('X-Studio-Token') != TOKEN:
            return self.send_json({'message': 'Invalid local session'}, 403)
        try:
            req_path = urlparse(self.path).path
            max_size = 9_500_000 if req_path in ('/api/floorplan', '/api/raster2seq') else 2_000_000
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= max_size:
                raise ValueError('Request too large or empty')
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                raise ValueError('Expected JSON object')
            if req_path.startswith('/api/auth/'):
                return self.auth_request(req_path, payload)
            if req_path == '/api/projects' or req_path.startswith('/api/projects/'):
                return self.project_request(req_path, payload)
            # Everything else builds, analyses or prices a design: logged-in users only.
            try:
                auth.user_id_for_token(self.session_token())
            except auth.AuthError as exc:
                return self.send_json({'message': str(exc)}, exc.status)
            except (RuntimeError, DatabaseError):
                return self.send_json({'message': 'Database se connection nahi ho saka. PostgreSQL aur .env check karein.'}, 503)
            if req_path == '/api/validate-scene':
                scene = Scene.model_validate(payload.get('scene')).model_dump()
                errors = validate(scene)
                return self.send_json({'valid': not errors, 'errors': errors, 'scene': scene})
            if req_path == '/api/repair-floorplan':
                from floorplan_scene import repair_floorplan_scene
                repaired, errors, actions = repair_floorplan_scene(payload.get('scene'))
                return self.send_json({'valid': not errors, 'errors': errors, 'actions': actions, 'scene': repaired})
            if req_path == '/api/auto-furnish':
                from floorplan_scene import auto_furnish_scene
                furnished, added, errors = auto_furnish_scene(payload.get('scene'), replace=bool(payload.get('replace')))
                return self.send_json({'valid': not errors, 'errors': errors, 'added': added, 'scene': furnished})
            if req_path == '/api/boq':
                from boq import generate_boq_bom, boq_to_csv
                scene = Scene.model_validate(payload.get('scene')).model_dump()
                report = generate_boq_bom(scene)
                if payload.get('format') == 'csv':
                    csv_bytes = boq_to_csv(report).encode('utf-8')
                    self.send_response(200)
                    self.send_header('Content-Type', 'text/csv; charset=utf-8')
                    self.send_header('Content-Disposition', 'attachment; filename="boq-bom.csv"')
                    self.send_header('Content-Length', str(len(csv_bytes)))
                    self.end_headers()
                    return self.wfile.write(csv_bytes)
                return self.send_json(report)
            kind = {'/api/design': 'design', '/api/interpret': 'interpret', '/api/suggest-layout': 'suggest-layout', '/api/build-brief': 'build-brief', '/api/plan-brief': 'plan-brief', '/api/build': 'build', '/api/render': 'render', '/api/floorplan': 'floorplan', '/api/floorplan-scene': 'floorplan-scene', '/api/raster2seq': 'raster2seq'}.get(req_path)
            if not kind:
                return self.send_error(404)
            if kind in ('build', 'render'):
                checked_scene(payload.get('scene'))
            if kind == 'floorplan':
                raster = payload.get('raster')
                if not isinstance(payload.get('image'), str) and not isinstance(raster, dict):
                    raise ValueError('Floor plan image upload/attach karein.')
                if isinstance(raster, dict) and not isinstance(raster.get('rooms'), list):
                    raise ValueError('Raster2Seq result mein room list missing hai.')
            if kind == 'floorplan-scene':
                if not isinstance(payload.get('packet'), dict):
                    raise ValueError('Analyzed floor plan data missing hai.')
            if kind in ('build-brief', 'plan-brief'):
                DesignBrief.model_validate(payload.get('brief'))
                if payload.get('previous') is not None:
                    checked_scene(payload['previous'])
            if kind == 'suggest-layout':
                DesignBrief.model_validate(payload.get('brief'))
                if payload.get('previous') is not None:
                    checked_scene(payload['previous'])
            checked_edits(payload.get('edits', {}))
            with LOCK:
                if any((j['status'] in ('queued', 'running') for j in JOBS.values())):
                    return self.send_json({'message': 'A job is already running. Wait for it to finish.'}, 409)
                job_id = uuid.uuid4().hex
                JOBS[job_id] = {'id': job_id, 'kind': kind, 'status': 'queued', 'message': 'Queued', 'created': time.time()}
            threading.Thread(target=run_job, args=(job_id, kind, payload), daemon=True).start()
            self.send_json({'id': job_id}, 202)
        except (ValueError, TypeError, KeyError) as exc:
            self.send_json({'message': str(exc)[:5000]}, 400)
if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8504)
    parser.add_argument('--host', default='0.0.0.0')
    args = parser.parse_args()
    try:
        init_db()
    except (RuntimeError, DatabaseError):
        print('WARNING: database not connected. Check DATABASE_URL in realistic-studio/.env and that PostgreSQL is running.')
    if not all(((OUTPUT / 'example' / (mode + '.glb')).exists() for mode in ('exterior', 'interior', 'cutaway'))):
        blender = shutil.which('blender')
        if blender:
            print('Preparing example residence (no Groq request)…', flush=True)
            subprocess.run([blender, '--background', '--factory-startup', '--threads', '6', '--python-exit-code', '1', '--python', str(ROOT / 'scripts/building.py'), '--', '--scene', str(ROOT / 'assets/demo.json'), '--out', str(OUTPUT / 'example')], cwd=ROOT, check=True)
    print(f'Architect Studio: http://{args.host}:{args.port}', flush=True)
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()
