"""Regression assertions against the generated site, separate from its builder."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import unittest

from updater.apply_beta_current_ground_names import literal

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / 'releases/public-stage-2.json').read_text())
INVENTORY = json.loads((ROOT / 'releases/public-stage-2.inventory.json').read_text())
REVISION = MANIFEST['baseline']['revision']


def at_baseline(path):
    return subprocess.check_output(['git', 'show', f'{REVISION}:{path}'], cwd=ROOT).decode()


@unittest.skipUnless(os.getenv('TFFC_PUBLIC_CANDIDATE'), 'Generate a candidate and set TFFC_PUBLIC_CANDIDATE')
class PublicCandidateTests(unittest.TestCase):
    root = Path(os.environ.get('TFFC_PUBLIC_CANDIDATE', '.'))

    def read(self, path):
        return (self.root / path).read_text()

    def test_exact_file_inventory_and_no_shared_live_routes_on_disk(self):
        actual = {}
        for path in self.root.rglob('*'):
            if path.is_file():
                body = path.read_bytes()
                actual[path.relative_to(self.root).as_posix()] = {
                    'bytes': len(body), 'sha256': hashlib.sha256(body).hexdigest()}
        self.assertEqual(actual, INVENTORY['files'])
        for path in MANIFEST['excluded_paths']:
            self.assertNotIn(path, actual)
        self.assertFalse(any(path.startswith(('beta/assets/astral-portal/', 'beta/assets/floating-cup/'))
                             for path in actual))

    def test_eligibility_locations_and_websites_match_public_source_exactly(self):
        source = at_baseline('clubfinder.html')
        engine = self.read('beta/clubfinder-beta.html')
        for name in ('ELIGIBLE', 'GROUNDS', 'LAW2_ORIGIN_LOCATIONS', 'CLUB_WEBSITES'):
            with self.subTest(name=name):
                a, b, baseline = literal(source, name)
                start, end, reviewed = literal(engine, name)
                self.assertEqual(source[a:b], engine[start:end])
                self.assertEqual(reviewed, baseline)
        sites = literal(engine, 'CLUB_WEBSITES')[2]
        eligible = literal(engine, 'ELIGIBLE')[2]
        locations = literal(engine, 'LAW2_ORIGIN_LOCATIONS')[2]
        self.assertEqual(len(sites), 423)
        self.assertEqual(len({item['name'] for item in eligible}), 651)
        self.assertEqual(sum(item['name'] in sites for item in eligible), 338)
        self.assertIn('Holmesdale FC', [item['name'] for item in eligible])
        self.assertNotIn('Petts Wood & Holmesdale FC', [item['name'] for item in eligible])
        self.assertEqual(next(item['ground'] for item in locations if item['name'] == 'Forest Green Rovers FC'),
                         'The Bolt New Lawn')

    def test_outreach_projection_cannot_expand_approved_website_destinations(self):
        engine = self.read('beta/clubfinder-beta.html')
        sites = literal(engine, 'CLUB_WEBSITES')[2]
        rows = json.loads(self.read('beta/public-club-details.json'))['rows']
        lookup = {name: row['website'] for row in rows for name in [row['club'], *row['identities']]}
        self.assertEqual(len(lookup), sum(len(row['identities']) + 1 for row in rows))
        self.assertEqual({k: v for k, v in lookup.items() if v}, sites)
        for club in ('Woking FC', 'Trafford', 'Trafford FC', 'Heacham FC'):
            self.assertIn(club, lookup)
            self.assertIsNone(lookup[club])
        self.assertIn("read('./public-club-details.json')", self.read('beta/club-details.js'))
        self.assertNotRegex(self.read('beta/club-details.js'), r'website_audit_queue|verified_batch')

    def test_legacy_app_contract_and_canonical_fallback(self):
        competition = json.loads(at_baseline('competition.json'))
        self.assertEqual(json.loads(self.read('beta/competition-fallback.json')), competition)
        self.assertEqual(literal(self.read('clubfinder.html'), 'EMBEDDED_COMPETITION_DATA')[2], competition)
        self.assertIn("'../../competition.json','../competition-fallback.json'", self.read('beta/barry-air/app.mjs'))
        self.assertFalse((self.root / 'competition.json').exists())
        for name, identity in (('tffac.webmanifest', '/'),
                               ('beta/keep-the-magic-shed.webmanifest', '/beta/keep-the-magic-shed')):
            document = json.loads(self.read(name))
            self.assertEqual(self.read(name), at_baseline(name))
            self.assertEqual(document['id'], identity)
            self.assertEqual(document['scope'], '/')
            self.assertTrue((self.root / document['start_url'][1:]).is_file())
            for icon in document['icons']:
                self.assertTrue((self.root / icon['src'][1:]).is_file())
        engine = self.read('beta/clubfinder-beta.html')
        self.assertIn('tinFoilFACupJourney_v7', engine)
        self.assertIn('tffc.clubfinderCampaignIdentity.v1', engine)
        self.assertNotIn("='tffc.clubfinderReturnSnapshot.v1';", engine)
        self.assertIn("='tffc.clubfinderReturnSnapshot.v1." + MANIFEST['release_id'] + "';", engine)
        self.assertNotRegex(engine, r'get\([\x27"](?:geometryProof|viewportFit|crestReport|crestMeasure|singleFrame)[\x27"]\)')
        self.assertNotIn('tffc.like.shed', self.read('beta/like-tffac.js'))
        self.assertNotIn('tffc.like.shed', self.read('beta/phone-frame-shed.js'))
        self.assertEqual(self.read('beta/like-config.json'), at_baseline('beta/like-config.json'))

    def test_generated_adapters_follow_public_origin_and_location_schema(self):
        engine = self.read('beta/clubfinder-beta.html')
        adapter = self.read('beta/barry-air/campaign-adapter.mjs')
        for name in ('ELIGIBLE', 'GROUNDS', 'LAW2_ORIGIN_LOCATIONS'):
            self.assertEqual(literal(adapter, name)[2], literal(engine, name)[2])
        self.assertEqual(literal(self.read('beta/club-details-engine.mjs'), 'ELIGIBLE')[2],
                         literal(engine, 'ELIGIBLE')[2])
