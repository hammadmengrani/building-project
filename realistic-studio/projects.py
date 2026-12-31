"""Saved projects. Every query is limited to the owner, so one user never sees another's."""
import uuid

from psycopg2.extras import Json

from db import connect

FEET_PER_METRE = 3.28084
# How many projects each plan may keep. None means no limit. Changing a saved project never counts.
PLANS = {'free': 3, 'pro': 20, 'business': None}


class ProjectError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


NOT_FOUND = 'Project nahi mila.'


def _usage(cursor, user_id, lock=False):
    """The user's plan and project count. With lock, two saves at once cannot both take the last place."""
    cursor.execute('SELECT plan FROM users WHERE id = %s' + (' FOR UPDATE' if lock else ''), (user_id,))
    plan = cursor.fetchone()['plan'].strip().lower()
    if plan not in PLANS:
        plan = 'free'
    cursor.execute('SELECT COUNT(*) AS used FROM projects WHERE user_id = %s', (user_id,))
    return {'plan': plan, 'used': cursor.fetchone()['used'], 'limit': PLANS[plan]}


def list_projects(user_id):
    """The user's projects with their plan usage."""
    with connect() as cursor:
        usage = _usage(cursor, user_id)
        cursor.execute(
            'SELECT id, name, updated_at FROM projects WHERE user_id = %s ORDER BY updated_at DESC', (user_id,))
        items = [dict(row, updated_at=row['updated_at'].isoformat()) for row in cursor.fetchall()]
    return {'projects': items, 'plans': PLANS, **usage}


def get_project(user_id, project_id):
    with connect() as cursor:
        cursor.execute(
            'SELECT id, name, scene_json, edits_json, prompt FROM projects WHERE id = %s AND user_id = %s',
            (project_id, user_id))
        row = cursor.fetchone()
    if not row:
        raise ProjectError(NOT_FOUND, 404)
    return {'id': row['id'], 'name': row['name'], 'scene': row['scene_json'],
            'edits': row['edits_json'], 'prompt': row['prompt'] or ''}


def save_project(user_id, scene, edits, name=None, prompt='', project_id=None):
    """Create a project, or replace the design of an existing one. The scene must already be validated."""
    if not isinstance(prompt, str) or len(prompt) > 10000:
        raise ProjectError('Invalid prompt')
    site = scene.get('site') or {}
    plot = [round(site[key] * FEET_PER_METRE, 2) if site.get(key) else None for key in ('width', 'depth')]
    values = [Json(scene), Json(edits), prompt, *plot]
    if project_id is None:
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
            raise ProjectError('Project ka naam likhein (80 characters tak).')
        query = ('INSERT INTO projects (scene_json, edits_json, prompt, plot_width_ft, plot_length_ft, id, user_id, name) '
                 'VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id, name')
        values += [uuid.uuid4().hex, user_id, name.strip()]
    else:
        query = ('UPDATE projects SET scene_json = %s, edits_json = %s, prompt = %s, plot_width_ft = %s, '
                 'plot_length_ft = %s, updated_at = now() WHERE id = %s AND user_id = %s RETURNING id, name')
        values += [str(project_id), user_id]
    with connect() as cursor:
        if project_id is None:
            usage = _usage(cursor, user_id, lock=True)
            if usage['limit'] is not None and usage['used'] >= usage['limit']:
                raise ProjectError(
                    f"{usage['plan'].title()} plan ki limit ({usage['limit']} projects) poori ho gayi. "
                    'Koi project delete karein ya plan upgrade karein.', 403)
        cursor.execute(query, values)
        row = cursor.fetchone()
    if not row:
        raise ProjectError(NOT_FOUND, 404)
    return dict(row)


def delete_project(user_id, project_id):
    with connect() as cursor:
        cursor.execute('DELETE FROM projects WHERE id = %s AND user_id = %s', (str(project_id), user_id))
        if not cursor.rowcount:
            raise ProjectError(NOT_FOUND, 404)
