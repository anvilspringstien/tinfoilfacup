"""Read-only review gate for a staged Public publish or rollback artifact."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

BARNOLDSWICK = 'https://www.pitchero.com/clubs/barnoldswicktown/'
RETIRED = {'barnoldswicktown.com', 'kendaltownfc.org', 'traffordfc.com'}
TEXT_TYPES = {'.html', '.htm', '.js', '.mjs', '.json', '.webmanifest', '.svg', '.xml', '.css'}
CORE_MAPS = ('clubfinder.html', 'beta/clubfinder-beta.html')
DETAILS = ('beta/public-club-details.json', 'updater/club_website_audit_queue.json')
ARCHIVE_ROUTES = (
    'beta/challenges-load-diagnostic-clubfinder.html',
    'beta/clubfinder-beta-DIAGNOSTIC-10B.html',
    'beta/clubfinder-beta-DIAGNOSTIC-10C.html',
    'beta/clubfinder-beta-DIAGNOSTIC-10D.html',
    'beta/clubfinder-beta-DIAGNOSTIC-11.html',
    'beta/clubfinder-c10-web-test.html',
    'beta/clubfinder-load-diagnostic-normal.html',
    'beta/clubfinder-shell-prototype-engine.js',
)
# These exact archive loaders and synthetic source are also excluded from Pages.
EXCLUDED_ARCHIVE_ASSETS = frozenset(ARCHIVE_ROUTES + (
    'beta/challenges-beta-DIAGNOSTIC-10B.html',
    'beta/challenges-beta-DIAGNOSTIC-10C.html',
    'beta/challenges-beta-DIAGNOSTIC-10D.html',
    'beta/challenges-load-diagnostic.html',
    'beta/clubfinder-load-diagnostic-shell.html',
    'beta/clubfinder-shell-prototype.html',
    'mission-control-worker/worker.mjs',
))
# Unchanged historical evidence and a test fixture. Neither is an application input.
HISTORICAL_NON_APP_FILES = {
    'docs/examples/public-club-facts-reconciliation-2026-11-26.json':
        'c615637c2c7ccec0ae6fb013c1a8cc740b7aa852f1adb34f5c1dc558b87f3a71',
    'tests/test_club_website_publication.js':
        '4c08af78da0778e9e8f228f4d6081ca51a39b0fa71ad486281d38fa0ff8114fe',
}
STAGE_2 = {
    'releases/public-stage-2.json': '5758f67a369fc9fd8ae8962778ce86927fc7e0b4aaeea6adf1f6a1a94da3d55f',
    'releases/public-stage-2.inventory.json': 'ccc5a28fed05dffeddc27fda3be86f57cd256378617760bdd4e3dc8d81d3ab31',
}
RETIRED_REFERENCE = re.compile(r'(?<![A-Za-z0-9.-])(?:www\.)?(?:' +
                               '|'.join(re.escape(domain) for domain in sorted(RETIRED))
                               + r')(?![A-Za-z0-9.-])', re.I)


def club_key(name):
    return re.sub(r'\s+fc$', '', ' '.join(name.casefold().split()))


def actual_link(url):
    return bool(url and isinstance(url, str) and url.strip())


def only_reviewed_links(mapping, path, errors):
    barnoldswick = []
    for club, url in mapping.items():
        key = club_key(club)
        if key == 'barnoldswick town':
            barnoldswick.append(url)
        if key in {'kendal town', 'trafford'} and actual_link(url):
            errors.append(f'{path}: {club} has a clickable website')
        if actual_link(url) and (urlsplit(url).hostname or '').removeprefix('www.') in RETIRED:
            errors.append(f'{path}: a mapped destination uses a retired host')
    if not barnoldswick or any(url != BARNOLDSWICK for url in barnoldswick):
        errors.append(f'{path}: Barnoldswick must resolve to the exact approved URL')


def map_from(path):
    text = path.read_text(encoding='utf-8')
    found = re.search(r'\b(?:const|let|var)\s+CLUB_WEBSITES\s*=\s*', text)
    if found is None:
        raise ValueError('website table missing')
    value = json.JSONDecoder().raw_decode(text[found.end():])[0]
    if not isinstance(value, dict):
        raise ValueError('website table is not a mapping')
    return value


def check(root, layout, provenance):
    errors = []
    for entry, sha in STAGE_2.items():
        p = provenance / entry
        if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest() != sha:
            errors.append(f'{entry}: accepted Stage 2 checksum does not match')
    for entry in CORE_MAPS:
        try:
            only_reviewed_links(map_from(root / entry), entry, errors)
        except (OSError, ValueError) as error:
            errors.append(f'{entry}: {error}')

    required_details = DETAILS[0] if layout == 'governed' else DETAILS[1]
    for entry in DETAILS:
        p = root / entry
        if not p.is_file() and entry != required_details:
            continue
        try:
            rows = json.loads(p.read_text(encoding='utf-8'))['rows']
            records = {}
            for row in rows:
                for name in {*row.get('identities', []), row['club']}:
                    if name in records and records[name] != row.get('website'):
                        raise ValueError('conflicting website in detail projection')
                    records[name] = row.get('website')
            only_reviewed_links(records, entry, errors)
        except (OSError, KeyError, TypeError, ValueError) as error:
            errors.append(f'{entry}: {error}')

    for p in sorted(root.rglob('*')):
        entry = p.relative_to(root).as_posix()
        if p.is_symlink():
            errors.append(f'{entry}: symlink in staged Public artifact')
            continue
        if not p.is_file():
            continue
        if entry in EXCLUDED_ARCHIVE_ASSETS:
            errors.append(f'{entry}: excluded archive or synthetic source is present')
            continue
        if entry in HISTORICAL_NON_APP_FILES:
            if hashlib.sha256(p.read_bytes()).hexdigest() != HISTORICAL_NON_APP_FILES[entry]:
                errors.append(f'{entry}: historical non-application evidence drifted')
            continue
        if entry in DETAILS or entry.startswith('updater/club_website_verified_batch_'):
            # Historical evidence URLs are separate from clickable publication fields.
            continue
        if p.suffix.lower() in TEXT_TYPES or entry in ARCHIVE_ROUTES:
            if RETIRED_REFERENCE.search(p.read_text(encoding='utf-8', errors='replace')):
                errors.append(f'{entry}: retired host in a Public asset')
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('artifact', type=Path, help='Actual staged Public output tree')
    parser.add_argument('--layout', choices=('live', 'governed'), required=True)
    parser.add_argument('--approved-locks', type=Path, required=True,
                        help='Repository checkout holding the original pinned Stage 2 manifest and inventory')
    args = parser.parse_args()
    errors = check(args.artifact, args.layout, args.approved_locks)
    if errors:
        for error in errors:
            print(f'HOLD {error}', file=sys.stderr)
        return 1
    print('PASS Public website safety, exact Barnoldswick link and retained Kendal and Trafford withdrawals')
    return 0


if __name__ == '__main__':
    sys.exit(main())
