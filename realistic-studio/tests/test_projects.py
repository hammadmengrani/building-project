"""Saving, reopening and deleting projects over real HTTP, inside a temporary database schema."""
from concurrent.futures import ThreadPoolExecutor
from http.cookiejar import CookieJar
import os
import json
from pathlib import Path
import unittest
import urllib.error
import urllib.request

import test_auth
from test_auth import db, server

SCENE = json.loads((Path(__file__).resolve().parents[1] / 'assets' / 'demo.json').read_text(encoding='utf-8'))


@unittest.skipUnless(os.environ.get('DATABASE_URL'), 'DATABASE_URL is not set')
class ProjectApiTests(unittest.TestCase):
    drop_schema = test_auth.AuthApiTests.drop_schema

    def setUp(self):
        test_auth.AuthApiTests.setUp(self)
        self.first = self.user('first@example.com')

    def user(self, email):
        """A separate browser, logged in as a new account."""
        browser = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))
        account = {'email': email, 'password': 'Password123'}
        self.request(browser, 'auth/signup', account)
        return browser

    def request(self, browser, path, payload=None):
        request = urllib.request.Request(
            f'http://127.0.0.1:{self.httpd.server_port}/api/{path}',
            data=None if payload is None else json.dumps(payload).encode(),
            headers={'X-Studio-Token': server.TOKEN})
        try:
            with browser.open(request) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def save(self, browser=None, **changes):
        payload = {'name': 'My home', 'scene': SCENE, 'edits': {}, 'prompt': 'two bedrooms', **changes}
        return self.request(browser or self.first, 'projects', payload)

    def test_save_list_and_reopen(self):
        status, saved = self.save(edits={'bed1': {'color': '#112233'}})
        self.assertEqual(status, 200, saved)
        listed = self.request(self.first, 'projects')[1]['projects']
        self.assertEqual([(p['id'], p['name']) for p in listed], [(saved['id'], 'My home')])
        opened = self.request(self.first, 'projects/' + saved['id'])[1]
        self.assertEqual(opened['scene'], server.checked_scene(SCENE))
        self.assertEqual(opened['edits'], {'bed1': {'color': '#112233'}})
        self.assertEqual(opened['prompt'], 'two bedrooms')

    def test_replace_keeps_one_project_and_its_name(self):
        saved = self.save()[1]
        status, replaced = self.save(id=saved['id'], name=None, prompt='changed')
        self.assertEqual((status, replaced['name']), (200, 'My home'))
        self.assertEqual(len(self.request(self.first, 'projects')[1]['projects']), 1)
        self.assertEqual(self.request(self.first, 'projects/' + saved['id'])[1]['prompt'], 'changed')

    def test_other_users_cannot_see_change_or_delete(self):
        saved = self.save()[1]
        other = self.user('other@example.com')
        self.assertEqual(self.request(other, 'projects')[1]['projects'], [])
        self.assertEqual(self.request(other, 'projects/' + saved['id'])[0], 404)
        self.assertEqual(self.save(other, id=saved['id'], prompt='stolen')[0], 404)
        self.assertEqual(self.request(other, 'projects/delete', {'id': saved['id']})[0], 404)
        self.assertEqual(self.request(self.first, 'projects/' + saved['id'])[1]['prompt'], 'two bedrooms')

    def test_delete(self):
        saved = self.save()[1]
        self.assertEqual(self.request(self.first, 'projects/delete', {'id': saved['id']})[0], 200)
        self.assertEqual(self.request(self.first, 'projects')[1]['projects'], [])
        self.assertEqual(self.request(self.first, 'projects/delete', {'id': saved['id']})[0], 404)

    def test_logged_out_is_refused(self):
        stranger = urllib.request.build_opener()
        self.assertEqual(self.request(stranger, 'projects')[0], 401)
        self.assertEqual(self.save(stranger)[0], 401)
        self.assertEqual(self.request(stranger, 'projects/delete', {'id': 'x'})[0], 401)

    def usage(self, browser=None):
        data = self.request(browser or self.first, 'projects')[1]
        return data['plan'], data['used'], data['limit']

    def set_plan(self, plan):
        with db.connect() as cursor:
            cursor.execute("UPDATE users SET plan = %s WHERE email = 'first@example.com'", (plan,))

    def fill(self, count):
        return [self.save()[0] for _ in range(count)]

    def test_free_plan_allows_three_projects(self):
        self.assertEqual(self.fill(3), [200, 200, 200])
        status, data = self.save()
        self.assertEqual(status, 403)
        self.assertIn('limit', data['message'])
        self.assertEqual(self.usage(), ('free', 3, 3))

    def test_changing_a_project_does_not_count(self):
        saved = [self.save()[1] for _ in range(3)]
        for _ in range(5):
            self.assertEqual(self.save(id=saved[0]['id'], prompt='changed')[0], 200)
        self.assertEqual(self.usage(), ('free', 3, 3))

    def test_delete_frees_a_place(self):
        saved = [self.save()[1] for _ in range(3)]
        self.request(self.first, 'projects/delete', {'id': saved[0]['id']})
        self.assertEqual(self.fill(2), [200, 403])

    def test_pro_business_and_downgrade(self):
        self.set_plan('pro')
        self.assertEqual(self.fill(21), [200] * 20 + [403])
        self.set_plan(' Business ')
        self.assertEqual(self.fill(2), [200, 200])
        self.assertEqual(self.usage(), ('business', 22, None))
        self.set_plan('free')
        self.assertEqual(self.save()[0], 403)
        listed = self.request(self.first, 'projects')[1]['projects']
        self.assertEqual(len(listed), 22)
        self.assertEqual(self.save(id=listed[0]['id'])[0], 200)

    def test_unknown_plan_is_treated_as_free(self):
        self.set_plan('gold')
        self.assertEqual(self.fill(4), [200, 200, 200, 403])

    def test_limits_are_per_user(self):
        self.fill(3)
        other = self.user('other@example.com')
        self.assertEqual(self.save(other)[0], 200)

    def test_saves_at_the_same_moment_cannot_pass_the_limit(self):
        with ThreadPoolExecutor(8) as pool:
            statuses = list(pool.map(lambda _: self.save()[0], range(8)))
        self.assertEqual(sorted(statuses), [200] * 3 + [403] * 5)
        self.assertEqual(self.usage(), ('free', 3, 3))

    def test_bad_data_is_not_saved(self):
        self.assertEqual(self.save(name='   ')[0], 400)
        self.assertEqual(self.save(name='x' * 81)[0], 400)
        self.assertEqual(self.save(scene={'width': 1})[0], 400)
        self.assertEqual(self.save(scene=None)[0], 400)
        self.assertEqual(self.save(edits={'a': {'color': 'red'}})[0], 400)
        with db.connect() as cursor:
            cursor.execute('SELECT COUNT(*) AS total FROM projects')
            self.assertEqual(cursor.fetchone()['total'], 0)


if __name__ == '__main__':
    unittest.main()
