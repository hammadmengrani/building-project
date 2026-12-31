"""Designs can only be built by logged-in users, from the website (cookie) or the phone app (Bearer)."""
import json
import os
from pathlib import Path
import unittest
import urllib.error
import urllib.request

import test_auth
from test_auth import server

SCENE = json.loads((Path(__file__).resolve().parents[1] / 'assets' / 'demo.json').read_text(encoding='utf-8'))
LOCKED = ['design', 'interpret', 'build', 'build-brief', 'plan-brief', 'render', 'floorplan', 'floorplan-scene',
          'raster2seq', 'suggest-layout', 'validate-scene', 'repair-floorplan', 'auto-furnish', 'boq']


@unittest.skipUnless(os.environ.get('DATABASE_URL'), 'DATABASE_URL is not set')
class LoginRequiredTests(unittest.TestCase):
    setUp = test_auth.AuthApiTests.setUp
    drop_schema = test_auth.AuthApiTests.drop_schema

    def request(self, path, payload=None, headers=None, browser=None):
        request = urllib.request.Request(
            f'http://127.0.0.1:{self.httpd.server_port}/api/{path}',
            data=None if payload is None else json.dumps(payload).encode(),
            headers={'X-Studio-Token': server.TOKEN, **(headers or {})})
        try:
            with (browser or urllib.request.build_opener()).open(request) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def account(self, **extra):
        return {'email': 'user@example.com', 'password': 'Password123', **extra}

    def register(self, browser=None, **extra):
        return self.request('auth/signup', self.account(**extra), browser=browser)[1]

    def test_every_design_route_needs_login(self):
        for route in LOCKED:
            status, data = self.request(route, {'scene': SCENE, 'prompt': 'a house'})
            self.assertEqual(status, 401, route)
        self.assertFalse(server.JOBS and any(j['status'] == 'queued' for j in server.JOBS.values()))
        self.assertEqual(self.request('boq', {'scene': SCENE}, {'Authorization': 'Bearer wrong'})[0], 401)

    def test_website_cookie_unlocks_and_logout_locks(self):
        data = self.register(self.browser)
        self.assertNotIn('session', data)
        self.assertEqual(self.request('boq', {'scene': SCENE}, browser=self.browser)[0], 200)
        self.request('auth/logout', {}, browser=self.browser)
        self.assertEqual(self.request('boq', {'scene': SCENE}, browser=self.browser)[0], 401)

    def test_phone_app_token_unlocks_and_logout_locks(self):
        session = self.register(client='mobile')['session']
        bearer = {'Authorization': f'Bearer {session}'}
        self.assertEqual(self.request('auth/me', headers=bearer)[1]['user']['email'], 'user@example.com')
        self.assertEqual(self.request('boq', {'scene': SCENE}, bearer)[0], 200)
        self.assertIn('session', self.request('auth/login', self.account(client='mobile'))[1])
        self.request('auth/logout', {}, bearer)
        self.assertEqual(self.request('boq', {'scene': SCENE}, bearer)[0], 401)


if __name__ == '__main__':
    unittest.main()
