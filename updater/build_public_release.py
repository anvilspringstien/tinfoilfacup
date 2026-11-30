#!/usr/bin/env python3
"""Generate or verify the unpublished Public release from reviewed Git blobs."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tempfile

from updater.apply_beta_current_ground_names import literal

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'releases/public-stage-2.json'
INVENTORY = ROOT / 'releases/public-stage-2.inventory.json'
FACT_TABLES = ('ELIGIBLE', 'GROUNDS', 'LAW2_ORIGIN_LOCATIONS', 'CLUB_WEBSITES')


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + '\n').encode()


def path(value):
    parsed = PurePosixPath(value)
    if (not parsed.parts or parsed.is_absolute() or '..' in parsed.parts
            or str(parsed) != value or '\\' in value):
        raise ValueError(f'Invalid release path: {value}')
    return value


def replace(text, old, new, count=1):
    if text.count(old) != count:
        raise ValueError(f'Unexpected source at transform anchor: {old[:120]}')
    return text.replace(old, new)


def remove_script(text, label):
    pattern = r'<script>\s*/\* ' + re.escape(label) + r'.*?</script>'
    result, count = re.subn(pattern, '', text, flags=re.S)
    if count != 1:
        raise ValueError(f'Expected one experimental script: {label}')
    return result


def clubfinder(text, baseline, release_id):
    ranges = []
    for name in FACT_TABLES:
        start, end, _ = literal(text, name)
        a, b, _ = literal(baseline, name)
        ranges.append((start, end, baseline[a:b]))
    for start, end, approved in sorted(ranges, reverse=True):
        text = text[:start] + approved + text[end:]
    text = replace(text, "q.get('singleFrame')==='0'||q.has('stats')", "q.has('stats')", 2)
    for label in ('Experimental opening-frame fit;', 'Read-only, opt-in BETA geometry recorder.',
                  'Legacy two-frame viewport fitter,'):
        text = remove_script(text, label)
    text = replace(text, "c.website||(typeof CLUB_WEBSITES!=='undefined'?CLUB_WEBSITES[c.name]:'')",
                   "CLUB_WEBSITES[c.name]", 3)
    text = replace(text, 'tffc.clubfinderReturnSnapshot.v1',
                   'tffc.clubfinderReturnSnapshot.v1.' + release_id)
    text = replace(text, "if(['/beta/','/beta/index.html','/beta/phone-frame-shed.html'].includes(shell))statsUrl.searchParams.set('shell','shed');\n      else if",
                   "if")
    text = replace(text, "shell==='shed'?'/beta/?view=campaign':shell==='public'?", "shell==='public'?")
    return text


def frame(text):
    start = text.index(' // Explicit opt-in follows')
    end = text.index(' const entries=', start)
    text = text[:start] + text[end:]
    text = replace(text, "splash:shed?'shed-splash.html':'public-splash.html'", "splash:'public-splash.html'")
    start = text.index(' const shedRoom=')
    end = text.index(' let report=', start)
    text = text[:start] + " const framedRoom=entry==='boot-room';\n" + text[end:]
    start = text.index('  const groundReview=')
    end = text.index('  if(framedRoom)', start)
    return text[:start] + ("  const destination=new URL(framedRoom?'boot-room/?frame=campaign'"
                           ":entries[entry]||entries.splash,base);\n") + text[end:]


def detail_loader(text):
    old = """ const [queue,competition,reviewed]=await Promise.all([read('../updater/club_website_audit_queue.json'),read('../competition.json'),read('../updater/club_website_verified_batch_04.json')]);
 const data=clubDetails(new URLSearchParams(location.search).get('club'),queue,competition,reviewed);"""
    new = """ const [published,competition]=await Promise.all([read('./public-club-details.json'),read('../competition.json')]);
 const name=new URLSearchParams(location.search).get('club');
 const key=value=>String(value||'').trim().toLocaleLowerCase('en-GB');
 const known=published.rows.some(row=>[row.club,...row.identities].some(value=>key(value)===key(name)));
 // Newly observed fixture identities can be looked up with no inferred club facts.
 if(name&&!known){
  const matches=new Set(Object.values(competition.fixtures||{}).flatMap(f=>[f.home,f.away])
   .filter(value=>typeof value==='string'&&!/\\s+or\\s+|\\s\\/\\s|\\b(?:winner|loser|tbc|tbd)\\b/i.test(value)&&key(value)===key(name)));
  if(matches.size===1)published.rows.push({club:[...matches][0],identities:[],website:null});
 }
 const data=clubDetails(name,published,competition);"""
    return replace(text, old, new)


def project_details(tables, evidence, exclusions):
    websites = tables['CLUB_WEBSITES']
    eligible = {row['name'] for row in tables['ELIGIBLE']}
    identities = eligible | {row['name'] for row in tables['GROUNDS']} | websites.keys()
    holds = {}
    for row in exclusions:
        names = set([row['club'], *row['aliases']])
        if names & websites.keys() or row['url'] in websites.values():
            raise ValueError(f"Withheld destination in Public facts: {row['club']}")
        holds.update((name, names) for name in names)
    identities |= holds.keys()
    groups = {name: {name} for name in identities}
    for row in evidence:
        names = set([row['club'], *row.get('aliases', [])]) & websites.keys()
        names = {name for name in names if websites[name] == row['url']}
        if len(names) > 1:
            group = set().union(*(groups[name] for name in names))
            groups.update((name, group) for name in group)
    groups.update(holds)
    result = []
    for names in sorted({tuple(sorted(group)) for group in groups.values()}):
        club = min(names, key=lambda name: (name not in eligible, name))
        urls = {websites[name] for name in names if name in websites}
        if len(urls) > 1:
            raise ValueError(f'Ambiguous Public websites: {names}')
        result.append({'club': club, 'identities': sorted(set(names) - {club}),
                       'website': next(iter(urls), None)})
    covered = [name.casefold() for row in result for name in [row['club'], *row['identities']]]
    if len(set(covered)) != len(covered):
        raise ValueError('Ambiguous Public detail identities')
    return {'schema_version': 1, 'rows': result}


def transform(name, text, baseline, release_id):
    if name == 'clubfinder':
        return clubfinder(text, baseline, release_id)
    if name == 'frame':
        return frame(text)
    if name == 'launcher':
        start = text.index(' // An older cached shell')
        end = text.index(' const shell=', start)
        return text[:start] + text[end:]
    if name == 'details-loader':
        return detail_loader(text)
    if name == 'details-page':
        return replace(text, 'href="index.html"', 'href="/"', 2)
    if name == 'barry-air':
        prefix = """if(new URLSearchParams(location.search).get('shell')==='shed'){
 for(const link of document.querySelectorAll('.return-campaign'))link.href='/beta/?view=campaign';
}
"""
        return replace(replace(text, prefix, ''), "'../competition.json'", "'../competition-fallback.json'")
    if name == 'likes':
        start = text.index(' let preview=false;')
        end = text.index('\n', start) + 1
        return replace(text[:start] + text[end:], '!config.enabled&&!preview', '!config.enabled', 2)
    if name == 'boot-room':
        start = text.index("  if(outer.pathname==='/beta/'")
        end = text.index("  outer.href='/beta/phone-frame.html", start)
        return text[:start] + text[end:]
    raise ValueError(f'Unknown transform: {name}')


def load_manifest(manifest):
    if manifest['schema_version'] != 1 or manifest['state'] != 'unpublished-review':
        raise ValueError('Expected an unpublished version 1 release manifest')
    revision = manifest['baseline']['revision']
    if not re.fullmatch(r'[0-9a-f]{40}', revision) or git('rev-parse', revision).decode().strip() != revision:
        raise ValueError('Expected an exact Git commit for the reviewed baseline')
    head = manifest['reviewed_main']['revision']
    if not re.fullmatch(r'[0-9a-f]{40}', head):
        raise ValueError('Expected an exact reviewed main revision')
    git('merge-base', '--is-ancestor', revision, head)
    observed = git('log', '--reverse', '--format=%H', f'{revision}..{head}').decode().splitlines()
    if observed != [item['revision'] for item in manifest['reviewed_main']['subsequent_changes']]:
        raise ValueError('Post-baseline review is incomplete')
    contents = {}
    for source, expected in manifest['inputs'].items():
        if expected['revision'] != revision:
            raise ValueError(f'Input does not belong to the reviewed baseline: {source}')
        contents[path(source)] = git('show', f'{revision}:{source}')
        if sha256(contents[source]) != expected['sha256']:
            raise ValueError(f'Source checksum mismatch: {source}')
    return contents


def build(manifest, output):
    inputs = load_manifest(manifest)
    baseline = inputs['clubfinder.html'].decode()
    tables = {name: literal(baseline, name)[2] for name in FACT_TABLES}
    pinned = manifest['baseline']['facts']
    for name in FACT_TABLES:
        start, end, _ = literal(baseline, name)
        if sha256(baseline[start:end].encode()) != pinned[name]:
            raise ValueError(f'Unreviewed baseline table: {name}')
    eligible, websites = tables['ELIGIBLE'], tables['CLUB_WEBSITES']
    observed = {'eligible': len({row['name'] for row in eligible}), 'mapping_keys': len(websites),
                'linked_eligible': sum(row['name'] in websites for row in eligible)}
    if len(eligible) != observed['eligible'] or observed != manifest['baseline']['coverage']:
        raise ValueError(f'Unexpected Public fact counts: {observed}')
    competition = json.loads(inputs['competition.json'])
    if competition != literal(baseline, 'EMBEDDED_COMPETITION_DATA')[2]:
        raise ValueError('Root Clubfinder fallback differs from the pinned canonical source')
    output.mkdir()
    artifacts = {}
    held = []
    evidence = []
    for source in manifest['baseline']['website_evidence']:
        batch = json.loads(inputs[source])
        evidence.extend(row for row in batch['verified'] if row['status'] == 'verified_official_club_site')
        held.extend(batch.get('withdrawn', []))
    details = project_details(tables, evidence, held)
    for spec in sorted(manifest['files'], key=lambda spec: spec['operation'] == 'adapter'):
        dest = path(spec['destination'])
        if dest in artifacts or dest in manifest['excluded_paths'] or manifest['shared_routes'].get('/' + dest):
            raise ValueError(f'Unapproved or duplicate destination: {dest}')
        kind = spec['operation']
        source = spec['sources'][0]
        target = output / dest
        target.parent.mkdir(parents=True, exist_ok=True)
        if kind == 'copy':
            target.write_bytes(inputs[source])
        elif kind == 'derived-fallback':
            target.write_text(json.dumps(competition, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        elif kind == 'public-details':
            target.write_bytes(json_bytes(details))
        elif kind == 'cached-public-entrance':
            target.write_text(
                '<!doctype html><html lang="en"><meta charset="utf-8"><title>Tin Foil FA Cup</title>\n'
                '<style>html{background:#141210;color:#f6f3e8}</style><script>\n'
                'location.replace((window===window.top?"/":"/beta/public-splash.html")+location.search+location.hash);\n'
                '</script><a href="/">Open Tin Foil FA Cup</a></html>\n', encoding='utf-8')
        elif kind == 'adapter':
            # Run the established adapter generator in its own source tree.
            with tempfile.TemporaryDirectory() as scratch:
                tree = Path(scratch)
                for name in spec['sources']:
                    target_input = tree / name
                    target_input.parent.mkdir(parents=True, exist_ok=True)
                    target_input.write_bytes((output / name).read_bytes() if name in artifacts else inputs[name])
                result = tree / dest
                result.parent.mkdir(parents=True, exist_ok=True)
                subprocess.run([sys.executable, '-X', 'utf8', str(tree / source)], check=True, stdout=subprocess.DEVNULL)
                target.write_bytes(result.read_bytes())
        else:
            target.write_text(transform(kind, inputs[source].decode(), baseline, manifest['release_id']), encoding='utf-8')
        data = target.read_bytes()
        artifacts[dest] = {'sha256': sha256(data), 'bytes': len(data)}
    return {'schema_version': 1, 'release_id': manifest['release_id'], 'files': artifacts}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--output', type=Path, help='New directory outside the Git checkout')
    mode.add_argument('--check', action='store_true', help='Generate twice and compare with the reviewed inventory')
    mode.add_argument('--inventory', action='store_true', help='Print a proposed inventory for independent review')
    parser.add_argument('--review-main', help='Verify the supplied main/base ref has been reviewed')
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_bytes())
    if args.review_main and git('rev-parse', '--verify', args.review_main).decode().strip() != manifest['reviewed_main']['revision']:
        parser.error('Main advanced after the recorded review. Account for the intervening commits before refreshing the candidate.')
    destination = args.output.resolve() if args.output else None
    if destination and (destination.exists() or destination.is_relative_to(ROOT)):
        parser.error('Output must be a new directory outside the checkout')
    with tempfile.TemporaryDirectory(dir=destination.parent if destination else None) as scratch:
        tree = Path(scratch) / 'candidate'
        inventory = json_bytes(build(manifest, tree))
        if args.inventory:
            sys.stdout.buffer.write(inventory)
            return
        if inventory != INVENTORY.read_bytes():
            raise SystemExit('Candidate differs from the reviewed release inventory')
        if args.check and inventory != json_bytes(build(manifest, Path(scratch) / 'repeat')):
            raise SystemExit('Candidate generation is not reproducible')
        if destination:
            tree.rename(destination)
    print(f"{manifest['release_id']}: {len(manifest['files'])} verified files; inventory SHA-256 {sha256(inventory)}")


if __name__ == '__main__':
    main()
