"""Signup, login and logout over real HTTP, inside a temporary database schema."""
from http.cookiejar import CookieJar
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import threading
import unittest
from unittest import mock
import urllib.error
import urllib.request
import uuid

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import auth
import db
import server

load_dotenv(ROOT.parent / '.env')
load_dotenv(ROOT / '.env', override=True)


class PasswordTests(unittest.TestCase):
    def test_hash_is_salted_and_verifies(self):
        first, second = auth.hash_password('secret-password'), auth.hash_password('secret-password')
        self.assertNotEqual(first, second)
        self.assertNotIn('secret-password', first)
        self.assertTrue(auth.password_matches('secret-password', first))
        self.assertFalse(auth.password_matches('Secret-password', first))


@unittest.skipUnless(os.environ.get('DATABASE_URL'), 'DATABASE_URL is not set')
class AuthApiTests(unittest.TestCase):
    def setUp(self):
        schema = 'test_' + uuid.uuid4().hex
        with db.connect() as cursor:
            cursor.execute(f'CREATE SCHEMA {schema}')
        self.addCleanup(self.drop_schema, schema)
        # libpq reads PGOPTIONS, so every connection made by the server uses the temporary schema.
        patcher = mock.patch.dict(os.environ, {'PGOPTIONS': f'-c search_path={schema}'})
        patcher.start()
        self.addCleanup(patcher.stop)
        db.init_db()
        auth.FAILURES.clear()
        quiet = mock.patch.object(server.Handler, 'log_message', lambda *args: None)
        quiet.start()
        self.addCleanup(quiet.stop)
        self.httpd = ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.jar = CookieJar()
        self.browser = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def drop_schema(self, schema):
        os.environ.pop('PGOPTIONS', None)
        with db.connect() as cursor:
            cursor.execute(f'DROP SCHEMA {schema} CASCADE')

    def call(self, path, payload=None, token=server.TOKEN):
        request = urllib.request.Request(
            f'http://127.0.0.1:{self.httpd.server_port}/api/auth/{path}',
            data=None if payload is None else json.dumps(payload).encode(),
            headers={'X-Studio-Token': token})
        try:
            with self.browser.open(request) as response:
                return response.status, json.load(response), response.headers
        except urllib.error.HTTPError as error:
            return error.code, json.load(error), error.headers

    def signup(self, email='user@example.com', password='Password123'):
        return self.call('signup', {'email': email, 'password': password})

    def rows(self, query):
        with db.connect() as cursor:
            cursor.execute(query)
            return cursor.fetchall()

    def test_signup_logs_in_and_stores_no_plain_secrets(self):
        status, data, headers = self.signup('  User@Example.com ')
        self.assertEqual((status, data['user']), (200, {'email': 'user@example.com', 'plan': 'free'}))
        self.assertIn('HttpOnly', headers['Set-Cookie'])
        self.assertIn('SameSite=Lax', headers['Set-Cookie'])
        self.assertEqual(self.call('me')[1]['user']['email'], 'user@example.com')
        cookie = next(iter(self.jar)).value
        self.assertNotEqual(self.rows('SELECT password_hash FROM users')[0]['password_hash'], 'Password123')
        self.assertNotEqual(self.rows('SELECT token_hash FROM sessions')[0]['token_hash'], cookie)

    def test_logout_ends_the_session_even_if_the_cookie_is_reused(self):
        self.signup()
        cookie = next(iter(self.jar)).value
        self.assertEqual(self.call('logout', {})[0], 200)
        self.assertIsNone(self.call('me')[1]['user'])
        self.assertIsNone(auth.user_for_token(cookie))

    def test_login_works_with_right_password_only(self):
        self.signup()
        self.call('logout', {})
        wrong = self.call('login', {'email': 'user@example.com', 'password': 'wrong-password'})
        unknown = self.call('login', {'email': 'nobody@example.com', 'password': 'Password123'})
        self.assertEqual((wrong[0], unknown[0]), (401, 401))
        self.assertEqual(wrong[1], unknown[1])
        self.assertEqual(self.call('login', {'email': 'USER@example.com', 'password': 'Password123'})[0], 200)

    def test_weak_passwords_are_refused(self):
        for password in ('Short1', 'alllowercase1', 'ALLCAPITALS1', 'NoNumbersHere'):
            self.assertEqual(self.signup(password=password)[0], 400, password)
        self.assertEqual(self.rows('SELECT id FROM users'), [])

    def test_bad_input_and_duplicates_are_refused(self):
        self.assertEqual(self.signup('not-an-email')[0], 400)
        self.assertEqual(self.signup(password='short')[0], 400)
        self.assertEqual(self.signup(password='x' * 129)[0], 400)
        self.assertEqual(self.call('signup', {'email': 5, 'password': None})[0], 400)
        self.assertEqual(self.signup()[0], 200)
        self.assertEqual(self.signup('USER@example.com')[0], 409)
        self.assertEqual(len(self.rows('SELECT id FROM users')), 1)

    def test_sql_in_email_is_just_text(self):
        self.signup()
        attack = {'email': "x'OR'1'='1@a.com", 'password': 'Password123'}
        self.assertEqual(self.call('login', attack)[0], 401)

    def test_expired_session_is_logged_out(self):
        self.signup()
        with db.connect() as cursor:
            cursor.execute("UPDATE sessions SET expires_at = now() - interval '1 second'")
        self.assertIsNone(self.call('me')[1]['user'])

    def test_repeated_wrong_passwords_are_slowed_down(self):
        self.signup()
        attempt = {'email': 'user@example.com', 'password': 'wrong-password'}
        statuses = [self.call('login', attempt)[0] for _ in range(auth.MAX_FAILURES + 1)]
        self.assertEqual(statuses[-2:], [401, 429])

    def test_post_needs_studio_token_and_unknown_route_is_404(self):
        self.assertEqual(self.call('signup', {'email': 'a@b.com', 'password': 'Password123'}, token='bad')[0], 403)
        request = urllib.request.Request(f'http://127.0.0.1:{self.httpd.server_port}/api/auth/nothing')
        with self.assertRaises(urllib.error.HTTPError) as caught:
            self.browser.open(request)
        self.assertEqual(caught.exception.code, 404)

    def test_database_down_gives_a_clear_message(self):
        with mock.patch.dict(os.environ, {'DATABASE_URL': 'host=127.0.0.1 port=1 dbname=x user=x'}):
            status, data, _ = self.signup()
        self.assertEqual(status, 503)
        self.assertIn('Database', data['message'])


if __name__ == '__main__':
    unittest.main()
