import copy
import unittest

from updater.canonical_historical_matches import reconcile


def result(**changes):
    return {
        "round": "Preliminary Round", "date": "2026-08-22", "home": "Town FC",
        "away": "City", "home_score": 1, "away_score": 2, "winner": "City",
        "status": "FT", "decision": "", "source_url": "https://example.test/results",
    } | changes


def competition(history, **changes):
    return {"season": "2026-27", "results": {}, "result_history": history, **changes}


EVIDENCE = {"season": "2026-27", "match_aliases": [], "administrative_holds": ["Hallen", "Roman Glass St George"]}


class HistoricalIdentityTests(unittest.TestCase):
    def test_complete_alias_history_and_repeatable_index(self):
        old = result()
        later = result(date="2026-09-05", round="First Round Qualifying")
        data = competition({"City": [old, later], "City FC": [later]}, fixtures={"City": "protected"})
        index, changes = reconcile(data, EVIDENCE)
        self.assertEqual(len(index["events"]), 2)
        self.assertEqual(data["result_history"]["City FC"], [old, later])
        self.assertEqual(data["fixtures"], {"City": "protected"})
        self.assertEqual(set(changes), {"City FC"})
        self.assertEqual(reconcile(data, EVIDENCE), (index, {}))

    def test_equal_scores_on_separate_dates_or_replay_roles_stay_distinct(self):
        rows = [result(), result(date="2026-08-23"), result(round="Preliminary Round Replay")]
        index, _ = reconcile(competition({"City": rows}), EVIDENCE)
        self.assertEqual(len(index["events"]), 3)

    def test_evidenced_match_alias_is_local_and_original_observations_survive(self):
        first = result(home="Town Wanderers", venue={"ground": "Old Ground", "postcode": "AB1 2CD"})
        other = result(home="Wanderers")
        observations = [{k: row[k] for k in ("home", "away", "source_url")} for row in (first, other)]
        evidence = EVIDENCE | {"match_aliases": [{
            "round": first["round"], "date": first["date"], "observations": observations,
        }]}
        data = competition({"City": [first, other],
            "City FC": [result(home="Wanderers", date="2026-08-28")]})
        index, _ = reconcile(data, evidence)
        paired = next(event for event in index["events"].values() if len(event["observations"]) == 2)
        self.assertCountEqual(paired["observations"], [first, other])
        self.assertEqual(len(index["events"]), 2)
        older_season = competition({"City": [first, other]}, season="2025-26")
        self.assertEqual(len(reconcile(older_season, evidence)[0]["events"]), 2)

    def test_suffix_similarity_without_shared_evidence_does_not_join_histories(self):
        data = competition({"City": [result()], "City FC": [result(
            date="2026-09-03", home="Other Club",
        )]})
        original = copy.deepcopy(data)
        self.assertEqual(reconcile(data, EVIDENCE)[1], {})
        self.assertEqual(data, original)

    def test_conflicting_scores_and_venues_are_retained_without_reconciliation(self):
        a = result(venue={"ground": "First", "postcode": "AB1 2CD"})
        b = result(away_score=3, venue={"ground": "Second", "postcode": "AB2 3CD"})
        data = competition({"City": [a, b], "City FC": []})
        index, changes = reconcile(data, EVIDENCE)
        self.assertEqual(index["events"], {})
        event = next(iter(index["ambiguous_groups"].values()))
        self.assertCountEqual(event["observations"], [a, b])
        self.assertCountEqual(event["review_reasons"], ["conflicting_observations", "conflicting_match_venues"])
        self.assertEqual(event["custody_status"], "review")
        self.assertEqual(changes, {})

    def test_venue_only_conflict_is_not_a_canonical_event(self):
        row = result(venue={"ground": "Ground A", "postcode": "AB1 2CD"})
        other = row | {"venue": {"ground": "Ground B", "postcode": "AB2 3CD"}}
        index, changes = reconcile(competition({"City": [row], "City FC": [other]}), EVIDENCE)
        self.assertEqual(index["events"], {})
        self.assertEqual(next(iter(index["ambiguous_groups"].values()))["review_reasons"],
                         ["conflicting_match_venues"])
        self.assertEqual(changes, {})

    def test_same_day_replay_identifiers_do_not_collapse(self):
        row = result(round="Preliminary Round Replay", source_match_id="one")
        other = row | {"source_match_id": "two"}
        index, changes = reconcile(competition({"City": [row, other]}), EVIDENCE)
        self.assertEqual(index["events"], {})
        self.assertEqual(next(iter(index["ambiguous_groups"].values()))["review_reasons"],
                         ["conflicting_source_match_identifiers"])
        self.assertEqual(changes, {})

    def test_transitive_name_chain_without_common_evidence_stays_separate(self):
        a, b = result(), result(date="2026-08-24")
        data = competition({"City": [a], "City FC": [a, b], "AFC City": [b]})
        original = copy.deepcopy(data)
        self.assertEqual(reconcile(data, EVIDENCE)[1], {})
        self.assertEqual(data, original)

    def test_exceptional_and_held_events_do_not_supply_legacy_custody(self):
        rows = [
            result(status="VOID", decision="voided-replay-ordered", winner=""),
            result(date="2026-08-24", status="AWARDED", decision="walkover"),
            result(date="2026-08-25", home="Hallen", winner=""),
            result(date="2026-08-26", home="Roman Glass St George"),
        ]
        data = competition({"City": rows, "City FC": [], "Hallen": [rows[2]]}, results={"City": rows[-1]})
        original = copy.deepcopy(data)
        index, changes = reconcile(data, EVIDENCE)
        self.assertEqual(data, original)
        self.assertEqual(changes, {})
        self.assertEqual(sum(event["custody_status"] == "review" for event in index["events"].values()), 2)
        self.assertEqual(sum(event["custody_status"] == "no_automatic_decision" for event in index["events"].values()), 2)


if __name__ == "__main__":
    unittest.main()
