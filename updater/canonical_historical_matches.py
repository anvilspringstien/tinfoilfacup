#!/usr/bin/env python3
"""Produce an evidence-preserving historical event index and reconcile alias histories."""
import argparse
from collections import defaultdict
from datetime import date
from hashlib import sha256
import json
from pathlib import Path

if __package__:
    from .reconcile_result_history_aliases import norm
else:
    from reconcile_result_history_aliases import norm

EVIDENCE = Path(__file__).with_name("historical-match-identity-evidence.json")


def encode(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def observation_key(row):
    return tuple(row.get(field) for field in ("round", "date", "home", "away", "source_url"))


def event_key(row, aliases):
    if not all(isinstance(value, str) and value for value in observation_key(row)):
        return None
    try:
        date.fromisoformat(row["date"])
    except ValueError:
        return None
    return aliases.get(observation_key(row), (
        row["round"], row["date"], norm(row["home"]), norm(row["away"])
    ))


def disposition(row):
    status = str(row.get("status", "")).upper()
    decision = str(row.get("decision", "")).lower()
    if status in {"VOID", "VOIDED"} or decision == "voided-replay-ordered":
        return "voided"
    if status in {"AWARDED", "W/O"} or decision == "walkover":
        return "administrative"
    if status in {"FT", "AET", "FT (AET)", "PENS"} and all(
        type(row.get(field)) is int for field in ("home_score", "away_score")
    ):
        return "played"
    return "unverified"


def decisive_signature(row):
    home, away = norm(row["home"]), norm(row["away"])
    winner = norm(row.get("winner"))
    side = "home" if winner and winner == home else "away" if winner and winner == away else winner
    return (row.get("home_score"), row.get("away_score"), disposition(row), row.get("decision") or "", side)


def build_index(data, evidence):
    if not data.get("season"):
        raise ValueError("Missing competition season")
    scoped = data["season"] == evidence["season"]
    holds = {norm(name) for name in evidence["administrative_holds"]} if scoped else set()
    aliases = {}
    for rule in evidence["match_aliases"] if scoped else []:
        preferred = rule["observations"][-1]
        key = (rule["round"], rule["date"], norm(preferred["home"]), norm(preferred["away"]))
        for row in rule["observations"]:
            observed = observation_key({**row, "round": rule["round"], "date": rule["date"]})
            if observed in aliases and aliases[observed] != key:
                raise ValueError(f"Conflicting reviewed match identity: {observed}")
            aliases[observed] = key
    groups = defaultdict(dict)
    unidentified = {}
    rows = list(data["results"].values())
    for history in data["result_history"].values():
        rows.extend(history)
    for row in rows:
        key = event_key(row, aliases)
        if key is None:
            unidentified[encode(row)] = row
        else:
            groups[key][encode(row)] = row
    events = {}
    ambiguous = {}
    blocked = set()
    for key, observations in sorted(groups.items()):
        rows = [observations[encoded] for encoded in sorted(observations)]
        match_id = sha256(encode([data["season"], *key]).encode()).hexdigest()
        statuses = sorted({disposition(row) for row in rows})
        venues = {encode(row["venue"]) for row in rows if row.get("venue")}
        venue_locations = {tuple(json.loads(v).get(k) for k in ("ground", "postcode")) for v in venues}
        reasons = []
        if any(norm(row[field]) in holds for row in rows for field in ("home", "away")):
            reasons.append("administrative_evidence_hold")
        if len({decisive_signature(row) for row in rows}) != 1:
            reasons.append("conflicting_observations")
        if len(venue_locations) > 1:
            reasons.append("conflicting_match_venues")
        identifiers = defaultdict(set)
        for row in rows:
            if row.get("source_match_id"):
                source = row.get("source_provider") or row["source_url"].split("/")[2:3]
                identifiers[encode(source)].add(str(row["source_match_id"]))
        if any(len(values) > 1 for values in identifiers.values()):
            reasons.append("conflicting_source_match_identifiers")
        if statuses == ["unverified"]:
            reasons.append("unverified_match_state")
        if reasons:
            blocked.add(key)
        # Source assertions stay separate from custody. In particular, a scored
        # observation with an empty winner is never promoted to a decision here.
        event = {
            "round": key[0], "date": key[1], "participant_keys": list(key[2:]),
            "observed_states": statuses,
            "winner_assertions": sorted({row["winner"] for row in rows if row.get("winner")}),
            "custody_status": "review" if reasons else (
                "source_winner_reported" if statuses == ["played"] and all(row.get("winner") for row in rows)
                else "no_automatic_decision"
            ),
            "review_reasons": reasons, "observations": rows,
        }
        conflicts = [reason for reason in reasons if reason.startswith("conflicting_")]
        if conflicts:
            # A grouping hypothesis is not a published match identity.
            ambiguous[match_id] = event
        else:
            events[match_id] = event
    index = {"schema_version": 1, "season": data["season"], "events": events,
             "unidentified_observations": [unidentified[k] for k in sorted(unidentified)]}
    if ambiguous:
        index["ambiguous_groups"] = ambiguous
    return index, aliases, holds, blocked


def verified_components(supported):
    """Require a common event across every bucket in a connected alias family."""
    remaining = set(supported)
    while remaining:
        component = {min(remaining)}
        shared = set(supported[min(component)])
        while True:
            adjacent = {label for label in remaining - component if shared & supported[label].keys()}
            if not adjacent:
                break
            component.update(adjacent)
            for label in adjacent:
                shared.update(supported[label])
        remaining.difference_update(component)
        if len(component) > 1 and set.intersection(*(set(supported[label]) for label in component)):
            yield sorted(component)


def reconcile(data, evidence):
    index, aliases, holds, blocked = build_index(data, evidence)
    history = data["result_history"]
    families = defaultdict(list)
    for label in history:
        families[norm(label)].append(label)
    added = {}
    for identity, labels in sorted(families.items()):
        if identity in holds or len(labels) < 2:
            continue
        # A bucket is evidence of membership only when its oriented row actually
        # names this participant. Never infer a club-wide alias from a match rule.
        eligible_by_label = {}
        for label in sorted(labels):
            supported = defaultdict(dict)
            for row in history[label]:
                key = event_key(row, aliases)
                if key is not None and key not in blocked and identity in key[2:] and disposition(row) == "played":
                    supported[key][encode(row)] = row
            eligible_by_label[label] = supported
        for component in verified_components(eligible_by_label):
            eligible = defaultdict(dict)
            for member in component:
                for key, observations in eligible_by_label[member].items():
                    eligible[key].update(observations)
            for label in component:
                existing = history[label]
                present = {event_key(row, aliases) for row in existing}
                additions = []
                for key in sorted(eligible):
                    if key in present:
                        continue
                    # Keep source labels and exact row metadata, including verified
                    # venue. Prefer a sourced venue over a bare observation.
                    rows = eligible[key]
                    matching = [row for row in rows.values() if identity in {norm(row["home"]), norm(row["away"])}]
                    if matching:
                        additions.append(min(matching, key=lambda row: (not bool(row.get("venue")), encode(row))))
                if additions:
                    history[label] = sorted([*existing, *additions], key=lambda row: row.get("date", ""))
                    added[label] = [observation_key(row) for row in additions]
    return index, added


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--receipt", type=Path, required=True)
    args = parser.parse_args()
    locations = {p.resolve() for p in (args.input, args.output, args.receipt)}
    if len(locations) != 3:
        parser.error("input, output and receipt must be distinct")
    data = json.loads(args.input.read_text())
    evidence = json.loads(EVIDENCE.read_text())
    index, added = reconcile(data, evidence)
    data["historical_match_index"] = index
    args.output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    args.receipt.write_text(json.dumps({"events": len(index["events"]), "ambiguous_groups": len(index.get("ambiguous_groups", {})), "added": added}, indent=2) + "\n")


if __name__ == "__main__":
    main()
