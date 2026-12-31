"""PostgreSQL storage for users, login sessions and projects."""
from contextlib import contextmanager
import os

import psycopg2
from psycopg2.extras import RealDictCursor

DatabaseError = psycopg2.Error

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'free',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (lower(email));
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    scene_json JSONB NOT NULL,
    edits_json JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS projects_by_user ON projects(user_id);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS prompt TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS brief_json JSONB;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS plot_width_ft REAL CHECK (plot_width_ft > 0);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS plot_length_ft REAL CHECK (plot_length_ft > 0);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS last_job_id TEXT;
"""


@contextmanager
def connect(url=None, **options):
    """Yield a cursor; commit on success, roll back on error, always close."""
    url = url or os.environ.get('DATABASE_URL')
    if not url:
        raise RuntimeError('DATABASE_URL is not set')
    connection = psycopg2.connect(url, connect_timeout=5, cursor_factory=RealDictCursor, **options)
    try:
        with connection, connection.cursor() as cursor:
            yield cursor
    finally:
        connection.close()


def init_db(url=None, **options):
    """Create any missing tables. Safe to run repeatedly."""
    with connect(url, **options) as cursor:
        cursor.execute(SCHEMA)
