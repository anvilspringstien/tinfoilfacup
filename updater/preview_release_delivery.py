#!/usr/bin/env python3
"""Stage and serve isolated Public and Shed previews. No deployment commands."""
import argparse
import base64
from contextlib import contextmanager
import fcntl
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import mimetypes
import os
from pathlib import Path
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
from urllib.parse import unquote, urlsplit

from updater.build_public_release import INVENTORY, MANIFEST, ROOT, json_bytes, path, sha256

POLICY = ROOT / 'releases/public-preview-policy.json'
CANONICAL = '/competition.json'
STATUS = '/beta/competition-check-status.json'
DEVICE_FIXTURE = '/__preview__/test-campaign'
ROOM = '/beta/boot-room/'
SHED_FALLBACKS = {'/beta/competition.json', '/beta/competition-fallback.json'}
TYPES = {'.mjs': 'text/javascript', '.js': 'text/javascript',
         '.webmanifest': 'application/manifest+json'}
SHED_ROOT = {'index.html', 'clubfinder.html', 'stats.html', 'tffac.webmanifest',
             'apple-touch-icon.png', 'tffac-icon-192.png', 'tffac-icon-512.png',
             'counter-config.json', 'journey-club-registry.json'}
SHED_EVIDENCE = {'updater/club_website_audit_queue.json', 'updater/club_website_verified_batch_04.json'}
SHED_SUFFIXES = {'.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.png',
                 '.webp', '.jpg', '.jpeg', '.svg', '.woff', '.woff2', '.ico'}


def slot_name(value):
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,79}', value):
        raise ValueError('Invalid local release slot name')
    return value


def safe_state(value):
    state = Path(value).resolve()
    if state.is_relative_to(ROOT):
        raise ValueError('Preview state must be outside the Git checkout')
    return state


def atomic_json(destination, value):
    # The old pointer remains readable until the complete replacement is durable.
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as out:
        temp = Path(out.name)
        try:
            out.write(json_bytes(value))
            out.flush()
            os.fsync(out.fileno())
            os.replace(temp, destination)
            fd = os.open(destination.parent, os.O_DIRECTORY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            temp.unlink(missing_ok=True)


class Releases:
    def __init__(self, state):
        self.state = safe_state(state)
        self.state.mkdir(mode=0o700, parents=True, exist_ok=True)
        if self.state.stat().st_uid != os.getuid() or self.state.stat().st_mode & 0o077:
            raise ValueError('Use a preview state directory accessible only to its owner')
        self.bundles = self.state / 'bundles'
        self.bundles.mkdir(exist_ok=True)
        self.pointer = self.state / 'active.json'

    @contextmanager
    def writer(self):
        with (self.state / 'writer.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            yield

    def inventory(self, receipt):
        try:
            raw = (self.bundles / slot_name(receipt['slot']) / 'inventory.json').read_bytes()
        except FileNotFoundError as error:
            raise ValueError('Selected release inventory is missing') from error
        if sha256(raw) != receipt['inventory_sha256']:
            raise ValueError('Release inventory digest mismatch')
        inventory = json.loads(raw)
        if inventory['schema_version'] != 1 or inventory['release_id'] != receipt['release_id']:
            raise ValueError('Release inventory identity mismatch')
        return inventory['files']

    def data(self, receipt, filename, entry):
        root = self.bundles / slot_name(receipt['slot']) / 'site'
        source = root / path(filename)
        if source.resolve() != source:
            raise ValueError('Symlink in a release bundle')
        try:
            data = source.read_bytes()
        except FileNotFoundError as error:
            raise ValueError('Selected release file is missing') from error
        if len(data) != entry['bytes'] or sha256(data) != entry['sha256']:
            raise ValueError('Release content digest mismatch')
        return data

    def verify(self, receipt):
        for name, entry in self.inventory(receipt).items():
            self.data(receipt, name, entry)

    def stage(self, slot, source, inventory_raw, expected_digest):
        slot_name(slot)
        if sha256(inventory_raw) != expected_digest:
            raise ValueError('Staged inventory differs from its reviewed digest')
        inventory = json.loads(inventory_raw)
        receipt = {'slot': slot, 'release_id': inventory['release_id'], 'inventory_sha256': expected_digest}
        expected = inventory['files']
        actual = set()
        for item in source.rglob('*'):
            if item.is_symlink():
                raise ValueError('Symlink in staged source')
            if item.is_file():
                actual.add(item.relative_to(source).as_posix())
        if actual != expected.keys():
            raise ValueError('Staged source does not match the inventory paths')
        if actual & {CANONICAL[1:], STATUS[1:]}:
            raise ValueError('Competition and verification feeds cannot be staged as application files')
        with self.writer():
            final = self.bundles / slot
            if final.exists():
                raise ValueError('Release slot already exists')
            with tempfile.TemporaryDirectory(dir=self.bundles) as working:
                staged = Path(working) / 'bundle'
                staged.mkdir()
                (staged / 'inventory.json').write_bytes(inventory_raw)
                (staged / 'receipt.json').write_bytes(json_bytes(receipt))
                for name, entry in expected.items():
                    data = (source / path(name)).read_bytes()
                    if len(data) != entry['bytes'] or sha256(data) != entry['sha256']:
                        raise ValueError(f'Staged content digest mismatch: {name}')
                    dest = staged / 'site' / name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(data)
                staged.rename(final)
        return receipt

    def status(self):
        try:
            return json.loads(self.pointer.read_bytes())
        except FileNotFoundError:
            return {'current': None, 'previous': None}

    def switch(self, slot=None, *, expected):
        with self.writer():
            state = self.status()
            current = state['current']
            if expected != (current['slot'] if current else None):
                raise ValueError('Active release changed. Check status before retrying.')
            if slot is None:
                revision = state['previous']
                if revision is None:
                    raise ValueError('No previous release recorded for rollback')
            else:
                revision = json.loads((self.bundles / slot_name(slot) / 'receipt.json').read_bytes())
                if revision['slot'] != slot:
                    raise ValueError('Release receipt belongs to another slot')
            if revision == current:
                raise ValueError('Release slot is already active')
            self.verify(revision)
            new_state = {'current': revision, 'previous': current}
            atomic_json(self.pointer, new_state)
            return new_state

    def public(self, filename):
        current = self.status()['current']
        if current is None:
            raise ValueError('No approved preview release selected')
        files = self.inventory(current)
        if filename not in files:
            raise FileNotFoundError(filename)
        return self.data(current, filename, files[filename]), current['slot']


class Shed:
    """Only intended website files are read from the chosen immutable Git tree."""
    def __init__(self, repo, ref):
        self.repo = repo
        self.revision = self.git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').decode().strip()
        self.files = set()
        for entry in self.git('ls-tree', '-rz', self.revision).split(b'\0'):
            if not entry:
                continue
            details, name = entry.decode().split('\t', 1)
            mode, kind, _ = details.split(' ')
            if kind == 'blob' and mode in {'100644', '100755'} and self.allowed(name):
                self.files.add(name)

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.repo)

    @staticmethod
    def allowed(name):
        if any(part.startswith('.') for part in Path(name).parts):
            return False
        return name in SHED_ROOT or name in SHED_EVIDENCE or (
            name.startswith(('beta/', 'assets/')) and Path(name).suffix in SHED_SUFFIXES)

    def read(self, filename):
        if filename not in self.files:
            raise FileNotFoundError(filename)
        return self.git('show', f'{self.revision}:{filename}'), self.revision


class PreviewServer(ThreadingHTTPServer):
    def __init__(self, address, lane, releases, shed, feed, status, tls=None, credential=None,
                 allow_postcodes=False, device_fixture=False):
        self.lane = lane
        self.releases = releases
        self.shed = shed
        self.feed = feed
        self.status = status
        self.credential = credential
        self.device_fixture = device_fixture
        self.connect_sources = "'self'" + (" https://api.postcodes.io" if allow_postcodes else "")
        super().__init__(address, PreviewHandler)
        self.hostnames = {self.server_address[0]}
        if self.server_address[0] == '127.0.0.1':
            self.hostnames.add('localhost')
        self.authorities = {f'{host}:{self.server_port}' for host in self.hostnames}
        if tls:
            self.socket = tls.wrap_socket(self.socket, server_side=True)

    def route(self, pathname):
        if pathname == DEVICE_FIXTURE:
            if self.lane != 'public' or not self.device_fixture:
                raise FileNotFoundError(pathname)
            return test_campaign_setup(), 'text/html; charset=utf-8', 'fixture'
        if pathname == CANONICAL or (self.lane == 'shed' and pathname in SHED_FALLBACKS):
            data = self.feed.read_bytes()
            snapshot = json.loads(data)
            if snapshot.get('schema_version') != 1 or not all(
                    key in snapshot for key in ('updated_at', 'result_history', 'fixtures', 'results')):
                raise ValueError('Invalid shared competition snapshot')
            return data, 'application/json', 'shared-canonical'
        if pathname == STATUS:
            return self.status.read_bytes(), 'application/json', 'shared-status'
        if pathname == ROOM + 'api/doors':
            return json_bytes({'open': False, 'until': 0, 'next': 'Isolated preview'}), 'application/json', 'fixture'
        if pathname == ROOM:
            return (b'<!doctype html><title>Preview fixture</title><h1>Boot Room &middot; isolated service fixture</h1>',
                    'text/html; charset=utf-8', 'fixture')
        if pathname.startswith(ROOM):
            raise FileNotFoundError(pathname)
        filename = path(pathname[1:] + ('index.html' if pathname.endswith('/') else ''))
        data, revision = (self.releases.public(filename) if self.lane == 'public' else self.shed.read(filename))
        extension = Path(filename).suffix
        return data, TYPES.get(extension) or mimetypes.guess_type(filename)[0] or 'application/octet-stream', revision


def test_campaign_setup():
    backup = json.loads((ROOT / 'tests/fixtures/release-preview-campaign.json').read_bytes())
    storage = json.dumps(backup).replace('<', '\\u003c')
    return ('''<!doctype html><html lang="en"><meta charset="utf-8">
<title>Private preview setup</title>
<h1>Prepare a disposable Campaign</h1>
<p>This creates a synthetic Campaign in your empty preview browser only.</p>
<button type="button" id="prepare">Prepare test Campaign</button>
<p id="setup-result" role="status"></p><a href="/">Open Public preview</a>
<script src="/beta/keep-the-magic-data.js"></script>
<script>
const fixture = DATA;
document.getElementById('prepare').onclick = () => {
  const result = document.getElementById('setup-result');
  try {
    if(TffcMagicBackup.KEYS.some(key => localStorage.getItem(key) !== null)){
      result.textContent = 'Existing preview Campaign retained.';
      return;
    }
    TffcMagicBackup.restore(localStorage, fixture);
    result.textContent = 'Test Campaign ready.';
  } catch {
    result.textContent = 'Test Campaign could not be prepared.';
  }
};
</script></html>
''').replace('DATA', storage, 1).encode()


class PreviewHandler(BaseHTTPRequestHandler):
    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError):
            # Navigation can cancel an in-flight response before the body is written.
            pass

    def log_message(self, *_):
        # Bookmarks and Boot Room fragments do not need preview access logs.
        pass

    def reply(self, code, body, media='text/plain; charset=utf-8', revision=None, **headers):
        self.send_response(code)
        self.send_header('Content-Type', media)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Robots-Tag', 'noindex, nofollow')
        self.send_header('Content-Security-Policy',
                         f"connect-src {self.server.connect_sources}; form-action 'self'; frame-src 'self'; "
                         "script-src 'self' 'unsafe-inline'; frame-ancestors 'self'")
        if revision is not None:
            self.send_header('X-TFFC-Preview-Release', revision)
        for key, value in headers.items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def do_GET(self):
        hosts = self.headers.get_all('Host', [])
        if len(hosts) != 1 or hosts[0] not in self.server.authorities:
            return self.reply(400, b'Unknown preview host')
        if self.server.credential:
            expected = b'Basic ' + base64.b64encode(b'preview:' + self.server.credential)
            supplied = self.headers.get('Authorization', '').encode()
            if not hmac.compare_digest(supplied, expected):
                return self.reply(401, b'Preview credentials required',
                                  **{'WWW-Authenticate': 'Basic realm="TFFC private preview"'})
        try:
            uri = urlsplit(self.path)
            pathname = unquote(uri.path, errors='strict')
        except (ValueError, UnicodeError):
            return self.reply(400, b'Invalid preview route')
        if (not self.path.startswith('/') or uri.netloc or not pathname or '\\' in pathname
                or '//' in pathname or any(ord(char) < 32 for char in pathname + uri.query)
                or any(part in {'.', '..'} or part.startswith('.') for part in pathname.split('/'))):
            return self.reply(400, b'Invalid preview route')
        if pathname in {'/beta', '/beta/barry-air', '/beta/boot-room'} or (
                self.server.lane == 'shed' and pathname in {'/', '/index.html'}):
            target = '/beta/' if pathname in {'/', '/index.html'} else pathname + '/'
            return self.reply(302, b'', Location=target + ('?' + uri.query if uri.query else ''))
        try:
            body, media, revision = self.server.route(pathname)
        except FileNotFoundError:
            # Missing active release/inventory is an integrity error, not a Shed lookup.
            return self.reply(404, b'This route is not in the selected preview')
        except (ValueError, KeyError, OSError, subprocess.CalledProcessError):
            return self.reply(503, b'Verified preview input unavailable')
        self.reply(200, body, media, revision)

    do_HEAD = do_GET

    def do_POST(self):
        self.reply(405, b'Preview writes are disabled', Allow='GET, HEAD')


def private_tls(args):
    address = ipaddress.IPv4Address(args.bind)
    if args.bind == '127.0.0.1' and not any((args.cert, args.key, args.password_file)):
        return None, None
    private = (ipaddress.ip_network('10.0.0.0/8'), ipaddress.ip_network('172.16.0.0/12'),
               ipaddress.ip_network('192.168.0.0/16'))
    if not (address.is_loopback or any(address in subnet for subnet in private)):
        raise ValueError('Use loopback or one explicit private LAN IPv4 address')
    if not all((args.cert, args.key, args.password_file)):
        raise ValueError('Private LAN preview requires an existing TLS cert, key and owner-only password file')
    if args.password_file.stat().st_uid != os.getuid() or args.password_file.stat().st_mode & 0o077:
        raise ValueError('Preview password file must be owner-only')
    password = args.password_file.read_bytes().strip()
    if len(password) < 24 or any(char < 33 or char > 126 for char in password):
        raise ValueError('Use a preview-only random ASCII password of at least 24 characters')
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(args.cert, args.key)
    return tls, password


def serve(args, releases):
    tls, password = private_tls(args)
    # Never take network upstreams or mount a source worktree as the Public root.
    shed = Shed(args.shed_repo.resolve(), args.shed_ref)
    feed = args.competition.resolve()
    status = args.check_status.resolve()
    common = (releases, shed, feed, status, tls, password,
              args.allow_postcodes, args.device_fixture)
    with PreviewServer((args.bind, args.public_port), 'public', *common) as public:
        with PreviewServer((args.bind, args.shed_port), 'shed', *common) as testing:
            protocol = 'https' if tls else 'http'
            print(json.dumps({server.lane: f'{protocol}://{args.bind}:{server.server_port}'
                              for server in (public, testing)}), flush=True)
            shed_thread = threading.Thread(target=testing.serve_forever, daemon=True)
            shed_thread.start()
            try:
                public.serve_forever()
            except KeyboardInterrupt:
                pass
            finally:
                testing.shutdown()
                shed_thread.join()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state', type=Path, required=True)
    command = parser.add_subparsers(dest='command', required=True)
    stage = command.add_parser('stage', help='Build and lock the accepted Stage 2 release')
    stage.add_argument('slot')
    activate = command.add_parser('activate', help='Change the local pointer')
    activate.add_argument('slot')
    activate.add_argument('--expect', required=True, help='Current slot, or - for an empty pointer')
    rollback = command.add_parser('rollback', help='Atomically restore the previous local pointer')
    rollback.add_argument('--expect', required=True)
    command.add_parser('status')
    run = command.add_parser('serve', help='Isolated previews, loopback by default')
    run.add_argument('--shed-ref', default='HEAD')
    run.add_argument('--shed-repo', default=ROOT, type=Path)
    run.add_argument('--competition', default=ROOT / 'competition.json', type=Path)
    run.add_argument('--check-status', default=ROOT / STATUS[1:], type=Path)
    run.add_argument('--bind', default='127.0.0.1')
    run.add_argument('--public-port', type=int, default=8765)
    run.add_argument('--shed-port', type=int, default=8766)
    run.add_argument('--cert', type=Path)
    run.add_argument('--key', type=Path)
    run.add_argument('--password-file', type=Path)
    run.add_argument('--device-fixture', action='store_true',
                     help='Enable an explicit disposable Campaign setup page for owner testing')
    run.add_argument('--allow-postcodes', action='store_true',
                     help='Allow the established postcode lookup host in this private preview only')
    args = parser.parse_args()
    try:
        releases = Releases(args.state)
        if args.command == 'serve':
            return serve(args, releases)
        if args.command == 'stage':
            policy = json.loads(POLICY.read_bytes())
            approval = policy['approved_stage_2']
            inventory = INVENTORY.read_bytes()
            manifest = MANIFEST.read_bytes()
            if (policy['state'] != 'isolated-preview-only'
                    or sha256(manifest) != approval['manifest_sha256']
                    or sha256(inventory) != approval['inventory_sha256']
                    or json.loads(inventory)['release_id'] != approval['release_id']):
                raise ValueError('Stage 2 files differ from the pinned preview approval')
            with tempfile.TemporaryDirectory() as temporary:
                output = Path(temporary) / 'site'
                subprocess.run([sys.executable, '-m', 'updater.build_public_release',
                                '--output', str(output)], cwd=ROOT, check=True, stdout=sys.stderr)
                result = releases.stage(args.slot, output, inventory, approval['inventory_sha256'])
        elif args.command == 'activate':
            result = releases.switch(args.slot, expected=None if args.expect == '-' else args.expect)
        elif args.command == 'rollback':
            result = releases.switch(expected=args.expect)
        else:
            result = releases.status()
        print(json.dumps(result, indent=2, sort_keys=True))
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, str(error) + '\n')


if __name__ == '__main__':
    main()
