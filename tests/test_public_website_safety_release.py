import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from updater.public_club_facts_guard import prove, render_websites, reviewed_websites
from updater.verify_public_website_safety import (
    BARNOLDSWICK, CORE_MAPS, DETAILS, EXCLUDED_ARCHIVE_ASSETS, RETIRED, check,
)

ROOT = Path(__file__).resolve().parents[1]
BASE = '2098b5b180abd84a929d204dde2336861910eadb'


class PublicWebsiteSafetyReleaseTests(unittest.TestCase):
    def test_exact_public_cli_dispositions(self):
        source = subprocess.check_output(['git', 'show', BASE + ':clubfinder.html'], cwd=ROOT).decode()
        old_shed = subprocess.check_output(['git', 'show', BASE + ':beta/clubfinder-beta.html'], cwd=ROOT).decode()
        batch = json.loads((ROOT / 'updater/club_website_verified_batch_32.json').read_text())
        approved = [{**row, 'verified_on': batch['verified_on']} for row in batch['verified']]
        withdrawn = [{**row, 'verified_on': batch['verified_on']} for row in batch['withdrawn']]
        public = render_websites(ROOT, source, approved, withdrawn)
        shed = render_websites(ROOT, old_shed, approved, withdrawn)
        evidence = reviewed_websites(ROOT)
        self.assertEqual(prove(ROOT, source, public, shed, {'approved': []}, evidence), (0, 2))
        with self.assertRaises(ValueError):
            prove(ROOT, source, public.replace(BARNOLDSWICK, 'https://unreviewed.example/'),
                  shed, {'approved': []}, evidence)

    def test_both_delivery_layouts_reject_unsafe_publish_or_rollback(self):
        for layout, detail in zip(('governed', 'live'), DETAILS):
            with self.subTest(layout=layout), tempfile.TemporaryDirectory() as directory:
                target = Path(directory)
                for route in CORE_MAPS:
                    p = target / route
                    p.parent.mkdir(parents=True, exist_ok=True)
                    p.write_bytes((ROOT / route).read_bytes())
                p = target / detail
                p.parent.mkdir(parents=True, exist_ok=True)
                queue = ROOT / DETAILS[1]
                p.write_bytes(queue.read_bytes())
                self.assertEqual(check(target, layout, ROOT), [])
                for route in EXCLUDED_ARCHIVE_ASSETS:
                    archived = target / route
                    archived.parent.mkdir(parents=True, exist_ok=True)
                    archived.write_text('// accidental old asset')
                    self.assertTrue(any(route in error for error in check(target, layout, ROOT)), route)
                    archived.unlink()
                rows = json.loads(p.read_text())
                kendal = next(row for row in rows['rows'] if row['club'] == 'Kendal Town FC')
                kendal['website'] = 'https://' + next(host for host in RETIRED if host.startswith('kendal')) + '/'
                p.write_text(json.dumps(rows))
                self.assertTrue(any('Kendal Town' in error for error in check(target, layout, ROOT)))

    def test_jekyll_exclusion_matches_exact_release_gate(self):
        config = (ROOT / '_config.yml').read_text()
        listed = {line.strip().removeprefix('- ') for line in config.splitlines()
                  if line.strip().startswith('- ')}
        self.assertEqual(listed, EXCLUDED_ARCHIVE_ASSETS | {'CNAME'})
        for route in EXCLUDED_ARCHIVE_ASSETS:
            self.assertTrue((ROOT / route).is_file())


if __name__ == '__main__':
    unittest.main()
