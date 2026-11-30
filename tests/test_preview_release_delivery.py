"""Exercise both real listeners, including a temporary two-release rehearsal."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from http.client import HTTPConnection
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest

from updater.build_public_release import INVENTORY, ROOT, json_bytes, sha256
from updater.preview_release_delivery import CANONICAL, DEVICE_FIXTURE, STATUS, PreviewServer, Releases, Shed


@contextmanager
def listeners(store, shed, feed, status):
    with PreviewServer(('127.0.0.1', 0), 'public', store, shed, feed, status) as public:
        with PreviewServer(('127.0.0.1', 0), 'shed', store, shed, feed, status) as testing:
            threads = [threading.Thread(target=server.serve_forever, daemon=True)
                       for server in (public, testing)]
            for thread in threads:
                thread.start()
            try:
                yield public.server_port, testing.server_port
            finally:
                public.shutdown()
                testing.shutdown()
                for thread in threads:
                    thread.join()


def request(port, url, method='GET', **headers):
    conn = HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        conn.request(method, url, headers=headers)
        response = conn.getresponse()
        return response.status, dict(response.getheaders()), response.read()
    finally:
        conn.close()


class PreviewRoutingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.candidate = cls.root / 'candidate'
        subprocess.run([sys.executable, '-m', 'updater.build_public_release',
                        '--output', str(cls.candidate)], cwd=ROOT, check=True)
        cls.inventory = INVENTORY.read_bytes()
        cls.shed_repo = cls.root / 'shed'
        cls.shed_repo.mkdir()
        cls.git('init', '-q')
        cls.git('config', 'user.name', 'Preview test')
        cls.git('config', 'user.email', 'preview@example.invalid')
        (cls.shed_repo / 'beta').mkdir()
        (cls.shed_repo / 'beta/index.html').write_bytes(b'Shed baseline')
        (cls.shed_repo / '.local-internal.json').write_bytes(b'synthetic secret canary')
        cls.git('add', '.')
        cls.git('commit', '-qm', 'Shed baseline')
        cls.first_shed = Shed(cls.shed_repo, 'HEAD')
        (cls.shed_repo / 'beta/index.html').write_bytes(b'UNPROMOTED SHED MARKER')
        (cls.shed_repo / 'beta/shed-marker.html').write_bytes(b'UNPROMOTED SHED MARKER')
        cls.git('add', '.')
        cls.git('commit', '-qm', 'Unpromoted Shed variant')
        cls.second_shed = Shed(cls.shed_repo, 'HEAD')

    @classmethod
    def git(cls, *args):
        return subprocess.check_output(['git', *args], cwd=cls.shed_repo)

    def setUp(self):
        self.working = tempfile.TemporaryDirectory()
        self.addCleanup(self.working.cleanup)
        self.directory = Path(self.working.name)
        self.store = Releases(self.directory / 'state')
        self.feed = self.directory / 'canonical.json'
        self.status = self.directory / 'status.json'
        self.feed.write_bytes((ROOT / 'competition.json').read_bytes())
        self.status.write_bytes((ROOT / STATUS[1:]).read_bytes())

    def stage(self, slot='approved'):
        return self.store.stage(slot, self.candidate, self.inventory, sha256(self.inventory))

    def test_public_uses_only_approved_file_inventory_and_shed_can_evolve(self):
        self.stage()
        self.store.switch('approved', expected=None)
        with listeners(self.store, self.first_shed, self.feed, self.status) as (public, shed):
            self.assertEqual(request(shed, '/beta/')[2], b'Shed baseline')
            original = request(public, '/')[2]
        with listeners(self.store, self.second_shed, self.feed, self.status) as (public, shed):
            self.assertEqual(request(public, '/')[2], original)
            self.assertEqual(request(shed, '/beta/')[2], b'UNPROMOTED SHED MARKER')
            self.assertEqual(request(shed, '/beta/shed-marker.html')[0], 200)
            probes = ['/beta/shed-marker.html', '/beta/shed-splash.html', '/beta/competition.json',
                      '/updater/club_website_audit_queue.json', '/.git/config', '/%2e%2e/.git/config']
            for route in probes:
                response, _, body = request(public, route)
                self.assertIn(response, {400, 404}, route)
                self.assertNotIn(b'UNPROMOTED SHED MARKER', body)
            self.assertEqual(request(shed, '/.local-internal.json')[0], 400)
            self.assertEqual(request(public, '/', Host='tinfoilfacup.com')[0], 400)
            self.assertEqual(request(public, '/', 'POST')[0], 405)
            self.assertEqual(request(public, DEVICE_FIXTURE)[0], 404)
            self.assertEqual(request(public, '/?release=shed', Cookie='preview=shed')[2], original)
            for name in ['/index.html', '/clubfinder.html?stats=1', '/beta/index.html',
                         '/beta/club-details.html?club=Trafford', '/beta/barry-air/',
                         '/beta/keep-the-magic-shed.html', '/tffac.webmanifest']:
                code, headers, body = request(public, name)
                self.assertEqual((code, headers['X-TFFC-Preview-Release']), (200, 'approved'))
                self.assertEqual(headers['Cache-Control'], 'no-store')
                self.assertNotIn(b'UNPROMOTED SHED MARKER', body)

    def test_one_feed_advances_independently_of_release_and_atomic_rollback(self):
        self.stage()
        source = self.directory / 'synthetic'
        shutil.copytree(self.candidate, source)
        modified = source / 'index.html'
        modified.write_bytes(modified.read_bytes() + b'<!-- synthetic approved successor -->\n')
        inventory = json.loads(self.inventory)
        inventory['release_id'] = 'synthetic-rehearsal-only'
        body = modified.read_bytes()
        inventory['files']['index.html'] = {'bytes': len(body), 'sha256': sha256(body)}
        raw = json_bytes(inventory)
        self.store.stage('successor', source, raw, sha256(raw))
        self.store.switch('approved', expected=None)
        with listeners(self.store, self.second_shed, self.feed, self.status) as (public, shed):
            with self.assertRaisesRegex(ValueError, 'changed'):
                self.store.switch('successor', expected=None)
            self.assertEqual(request(public, '/')[2], (self.candidate / 'index.html').read_bytes())
            self.store.switch('successor', expected='approved')
            code, headers, received = request(public, '/')
            self.assertEqual((code, headers['X-TFFC-Preview-Release'], received), (200, 'successor', body))
            self.assertIn(b'UNPROMOTED SHED MARKER', request(shed, '/beta/')[2])
            first_feed = request(public, CANONICAL)[2]
            self.assertEqual(request(shed, CANONICAL)[2], first_feed)
            later = json.loads(first_feed)
            later['updated_at'] = '2026-11-30T23:00:00Z'
            pending = self.feed.with_suffix('.next')
            pending.write_bytes(json_bytes(later))
            pending.replace(self.feed)
            new_feed = request(shed, '/beta/competition.json')[2]
            self.assertNotEqual(new_feed, first_feed)
            self.assertEqual(request(public, CANONICAL)[2], new_feed)
            self.assertEqual(request(shed, STATUS)[2], request(public, STATUS)[2])
            approved_body = (self.candidate / 'index.html').read_bytes()
            with ThreadPoolExecutor(max_workers=4) as pool:
                before = [pool.submit(request, public, '/') for _ in range(8)]
                state = self.store.switch(expected='successor')
                after = [pool.submit(request, public, '/') for _ in range(8)]
                for response in before + after:
                    code, headers, received = response.result()
                    slot = headers['X-TFFC-Preview-Release']
                    self.assertEqual(code, 200)
                    self.assertEqual(received, {'approved': approved_body, 'successor': body}[slot])
            self.assertEqual((state['current']['slot'], state['previous']['slot']), ('approved', 'successor'))
            self.assertEqual(request(public, '/')[2], (self.candidate / 'index.html').read_bytes())
            self.assertEqual(request(public, CANONICAL)[2], new_feed)
            self.assertEqual(request(shed, CANONICAL)[2], new_feed)

    def test_missing_or_modified_bundle_fails_closed(self):
        self.stage()
        with listeners(self.store, self.second_shed, self.feed, self.status) as (public, shed):
            self.assertEqual(request(public, '/beta/index.html')[0], 503)
            self.assertEqual(request(shed, '/beta/index.html')[0], 200)
            self.store.switch('approved', expected=None)
            result = self.store.bundles / 'approved' / 'site' / 'beta/index.html'
            result.write_bytes(b'corrupt bytes')
            self.assertEqual(request(public, '/beta/index.html')[0], 503)
            result.unlink()
            self.assertEqual(request(public, '/beta/index.html')[0], 503)
            self.assertEqual(request(shed, '/beta/index.html')[2], b'UNPROMOTED SHED MARKER')
