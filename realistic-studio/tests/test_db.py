"""Needs PostgreSQL. Everything happens in a temporary schema that is removed afterwards."""
import os
from pathlib import Path
import sys
import unittest
import uuid

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import db

load_dotenv(ROOT.parent / '.env')
load_dotenv(ROOT / '.env', override=True)


@unittest.skipUnless(os.environ.get('DATABASE_URL'), 'DATABASE_URL is not set')
class DatabaseTests(unittest.TestCase):
    def setUp(self):
        schema = 'test_' + uuid.uuid4().hex
        with db.connect() as cursor:
            cursor.execute(f'CREATE SCHEMA {schema}')
        self.addCleanup(self.drop_schema, schema)
        self.options = {'options': f'-c search_path={schema}'}
        db.init_db(**self.options)

    def drop_schema(self, schema):
        with db.connect() as cursor:
            cursor.execute(f'DROP SCHEMA {schema} CASCADE')

    def add_user(self, email='a@example.com'):
        with db.connect(**self.options) as cursor:
            cursor.execute(
                'INSERT INTO users (email, password_hash) VALUES (%s, %s) RETURNING id', (email, 'x'))
            return cursor.fetchone()['id']

    def test_init_twice_keeps_data_and_defaults_to_free_plan(self):
        self.add_user()
        db.init_db(**self.options)
        with db.connect(**self.options) as cursor:
            cursor.execute('SELECT plan FROM users')
            rows = cursor.fetchall()
        self.assertEqual([row['plan'] for row in rows], ['free'])

    def test_email_is_unique_ignoring_case(self):
        self.add_user('a@example.com')
        with self.assertRaises(db.DatabaseError):
            self.add_user('A@Example.com')

    def test_deleting_user_deletes_their_projects(self):
        user_id = self.add_user()
        with db.connect(**self.options) as cursor:
            cursor.execute(
                'INSERT INTO projects (id, user_id, name, scene_json) VALUES (%s, %s, %s, %s)',
                ('p1', user_id, 'Home', '{}'))
            cursor.execute('DELETE FROM users WHERE id = %s', (user_id,))
            cursor.execute('SELECT COUNT(*) AS total FROM projects')
            total = cursor.fetchone()['total']
        self.assertEqual(total, 0)


if __name__ == '__main__':
    unittest.main()
