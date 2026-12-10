import sys
import unittest
from pathlib import Path
from urllib.error import HTTPError
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'updater'))
from import_draw_announcement import parse_announcement
from draw_ball_numbers import FA_NEWS_INDEXES, discover_article_urls, draw_schedule_at, verify_article_context

class AnnouncementTests(unittest.TestCase):
    def setUp(self):
        self.raw = (ROOT / 'tests/fixtures/draw-announcement-first-proper.html').read_text()
        self.url = 'https://www.thefa.com/news/2026/oct/16/emirates-fa-cup-first-round-draw-to-be-broadcast-on-tnt-sports-20261610'
    def parse(self, **kwargs):
        args = dict(raw=self.raw, source_url=self.url, round_name='First Round Proper',
                    at='2026-10-19T18:35:00+01:00', expected_balls=80)
        args.update(kwargs)
        return parse_announcement(**args)
    def test_official_numbers(self):
        result = self.parse()
        self.assertEqual(result['ball_numbers']['AFC Fylde'], 64)
        self.assertEqual(len(result['ball_numbers']), 80)
        self.assertEqual(result['source_url'], self.url)
    def test_rejects_unconfirmed_metadata(self):
        for changes in [dict(source_url='https://example.com/'),
                        dict(round_name='Second Round Proper'),
                        dict(at='2026-10-20T18:35:00+01:00'),
                        dict(at='2026-10-19T19:35:00+01:00'),
                        dict(at='2026-10-19T18:35:00'),
                        dict(raw=self.raw.replace('<strong>64</strong>', '<strong>63</strong>'))]:
            with self.subTest(changes=list(changes)), self.assertRaises(ValueError):
                self.parse(**changes)

    def test_watcher_discovers_and_verifies_article_after_index_timeout(self):
        older = 'https://www.thefa.com/news/2026/oct/12/first-round-draw'

        def fetch(url):
            if url == FA_NEWS_INDEXES[0]:
                raise HTTPError(url, 504, 'Gateway Timeout', {}, None)
            self.assertEqual(url, FA_NEWS_INDEXES[1])
            return f'<a href="{older}">Older draw</a><a href="{self.url}">Latest draw</a>'

        self.assertEqual(discover_article_urls(fetch), [self.url, older])
        article = '<h1>The Emirates FA Cup first round proper draw</h1>' + self.raw
        fixtures = [{'date': '2026-10-17'}]
        self.assertEqual(verify_article_context(article, self.url, 'First Round Proper', fixtures), '2026-27')
        with self.assertRaisesRegex(ValueError, 'does not identify the target'):
            verify_article_context(article, self.url, 'Second Round Proper', fixtures)
        with self.assertRaisesRegex(ValueError, 'different seasons'):
            verify_article_context(article, self.url, 'First Round Proper', [{'date': '2025-10-17'}])

    def test_watcher_keeps_saved_article_when_both_indexes_timeout(self):
        def fetch(url):
            raise HTTPError(url, 504, 'Gateway Timeout', {}, None)

        self.assertEqual(discover_article_urls(fetch, self.url), [self.url])
        self.assertEqual(discover_article_urls(fetch), [])

    def test_watcher_schedule_uses_season_weekday_and_london_timezone(self):
        for day, time, expected in [
            ('Monday 9 November', 'approximately 6.45pm GMT', '2026-11-09T18:45:00+00:00'),
            ('Monday 19 October', '6.35pm BST', '2026-10-19T18:35:00+01:00'),
            ('Monday 11 January', '7pm GMT', '2027-01-11T19:00:00+00:00'),
            ('Monday 9 November', '6.45pm BST', None),
            ('Tuesday 9 November', '6.45pm GMT', None),
            ('Monday 9 November', None, None),
        ]:
            with self.subTest(day=day, time=time):
                self.assertEqual(draw_schedule_at({'date_text': day, 'time_text': time}, '2026-27'), expected)

    def test_third_round_article_structure_and_registry(self):
        import json
        from auto_draw import compatible, norm
        from draw_ball_numbers import (parse_ball_numbers, draw_schedule,
                                       registry_entrants, validate_ball_slots,
                                       classify_ball_slots)
        registry = json.loads((ROOT / 'journey-club-registry.json').read_text())
        entrants = registry_entrants(registry, '2026-27', 'Third Round Proper', 44)
        # Representative official markup, with the exact observed lead-in and
        # schedule syntax; remaining outgoing ties are explicitly synthetic.
        fixtures = [
            dict(home='Wimborne Town', away='Bradford City', round='Second Round Proper', date='2026-12-04'),
            dict(home='Wycombe Wanderers', away='Milton Keynes Dons', round='Second Round Proper', date='2026-12-04'),
        ] + [dict(home=f'Synthetic Home {i}', away=f'Synthetic Away {i}',
                  round='Second Round Proper', date='2026-12-05') for i in range(18)]
        labels = entrants + ['Bradford City', 'Milton Keynes Dons'] + [
            f'{f["home"]} or {f["away"]}' for f in fixtures[2:]]
        body = ('<h1>Emirates FA Cup third round draw</h1><p>'
                '<strong>The Emirates FA Cup third round draw will be made on Monday 7 December live on TNT Sports.</strong><br />'
                'Coverage starting at 6:30pm GMT. The draw is scheduled for approximately 6:40pm GMT.<br />'
                '<strong>The ball numbers for the third round draw are listed below:</strong><br />&nbsp;<br />'
                + '<br />'.join(f'{i} {label}' for i, label in enumerate(labels, 1)) + '</p>')
        url = 'https://www.thefa.com/news/2026/dec/04/fa-cup-third-round-draw-details-20260412'
        self.assertEqual(verify_article_context(body, url, 'Third Round Proper', fixtures), '2026-27')
        self.assertEqual(draw_schedule_at(draw_schedule(body), '2026-27'), '2026-12-07T18:40:00+00:00')
        balls = parse_ball_numbers(body, url, 64)
        matches = validate_ball_slots(balls, fixtures, compatible, norm, entrants)
        self.assertEqual(len(matches), 20)
        history = [{**fixtures[0], 'winner': 'Bradford City', 'status': 'FT', 'source_url': url}]
        verified, withheld = classify_ball_slots(matches, fixtures, history, norm)
        self.assertEqual([x['clubs'] for x in verified], [['Bradford City']])
        self.assertEqual(len(withheld), 19)
        for bad in (body.replace('1 AFC Bournemouth', '2 AFC Bournemouth', 1),
                    body.replace('1 AFC Bournemouth', '1 Arsenal FC', 1),
                    body.replace('1 AFC Bournemouth', '1 Unknown Entrant', 1),
                    body.replace('1 AFC Bournemouth', '1 AFC Bournemouth or Arsenal FC', 1)):
            with self.assertRaises(ValueError):
                validate_ball_slots(parse_ball_numbers(bad, url, 64), fixtures, compatible, norm, entrants)
        with self.assertRaises(ValueError):
            registry_entrants(registry, '2025-26', 'Third Round Proper', 44)
        with self.assertRaises(ValueError):
            registry_entrants(registry, '2026-27', 'Third Round Proper', 45)
        with self.assertRaises(ValueError):
            validate_ball_slots(balls, fixtures[:-1], compatible, norm, entrants)

    def test_conditional_slot_resolves_only_verified_canonical_winner(self):
        from auto_draw import norm
        from draw_ball_numbers import classify_ball_slots
        fixture = dict(home='Port Vale', away='Leyton Orient',
                       round='Second Round Proper', date='2026-12-05')
        entry = dict(number=57, clubs=['Port Vale', 'Leyton Orient'])
        result = dict(fixture, winner='Leyton Orient', status='FT',
                      source_url='https://example.org/result', decision='penalties',
                      home_score=2, away_score=2, home_pens=3, away_pens=5)
        def classify(history, ball=entry):
            return classify_ball_slots({0: ball}, [fixture], history, norm)

        for winner in ('Leyton Orient', 'Port Vale'):
            with self.subTest(winner=winner):
                verified, withheld = classify([dict(result, winner=winner)])
                self.assertEqual(verified, [dict(number=57, clubs=[winner])])
                self.assertEqual(withheld, [])
        self.assertEqual(classify([result, dict(result, winner='Leyton Orient FC')])[0],
                         [dict(number=57, clubs=['Leyton Orient'])])
        for history in ([], [dict(result, winner='')], [dict(result, status='LIVE')],
                        [dict(result, source_url='')], [dict(result, date='2026-12-04')],
                        [dict(result, round='First Round Proper')],
                        [dict(result, away='Other Club')],
                        [dict(result, winner='Other Club')],
                        [result, dict(result, winner='Port Vale')]):
            with self.subTest(history=history):
                verified, withheld = classify(history)
                self.assertEqual(verified, [])
                self.assertEqual(len(withheld), 1)
                self.assertEqual(withheld[0]['number'], 57)
        self.assertEqual(classify([result], dict(number=57, clubs=['Port Vale']))[0], [])
        self.assertEqual(entry['clubs'], ['Port Vale', 'Leyton Orient'])

    def test_legacy_separate_paragraph_and_ordered_list(self):
        from draw_ball_numbers import parse_ball_numbers
        for body in ('<p>The ball numbers are listed below:</p><p>1. Alpha<br />2. Beta</p>',
                     '<ol><li>Alpha</li><li>Beta</li></ol>'):
            self.assertEqual([e['number'] for e in parse_ball_numbers(body, self.url, 2)['entries']], [1, 2])


if __name__ == '__main__':
    unittest.main()
