import unittest

from updater.public_competition_logic_guard import OLD, NEW, prove


class CompetitionLogicBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.original = 'unchanged factual records\n' + OLD + '\nunchanged runtime'
        self.proposed = self.original.replace(OLD, NEW)
        self.source = "identity_block = r'''" + OLD + "'''\nunchanged generator"
        self.generated = self.source.replace(OLD, NEW)
        self.data = b'canonical competition'

    def check(self, proposed=None, generated=None, data=None, original=None, source=None):
        prove(self.original if original is None else original,
              self.proposed if proposed is None else proposed,
              self.source if source is None else source,
              self.generated if generated is None else generated,
              self.data, self.data if data is None else data)

    def test_exact_reviewed_change(self):
        self.check()

    def test_reject_extra_runtime(self):
        with self.assertRaises(ValueError):
            self.check(proposed=self.proposed + '\nalert(1)')

    def test_reject_factual_drift(self):
        with self.assertRaises(ValueError):
            self.check(proposed=self.proposed.replace('unchanged factual records', 'changed ground'))

    def test_reject_other_source_changes(self):
        with self.assertRaises(ValueError):
            self.check(generated=self.generated + '\n# unrelated change')

    def test_reject_competition_change(self):
        with self.assertRaises(ValueError):
            self.check(data=b'altered competition')

    def test_reject_wrong_season(self):
        with self.assertRaises(ValueError):
            self.check(proposed=self.proposed.replace('2026-27', '2027-28'))

    def test_reject_missing_or_duplicate_anchor(self):
        for original in ('no anchor', self.original + OLD):
            with self.subTest(original=original):
                with self.assertRaises(ValueError):
                    self.check(original=original)

    def test_reject_no_runtime_change(self):
        with self.assertRaises(ValueError):
            self.check(proposed=self.original)


if __name__ == '__main__':
    unittest.main()
