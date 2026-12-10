#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { isDeepStrictEqual, parseArgs } = require('node:util');
const { scan, hash } = require('./campaign_continuity_shadow.js');

const paths = { standalone: 'clubfinder.html', framed: 'beta/clubfinder-beta.html' };
const evidenceHolds = {
  season: '2026-27',
  note: 'Official administrative disposition pending FA Competitions confirmation. No exit or transfer inferred.',
  origins: ['Hallen FC', 'Roman Glass St George FC'],
};
const decisionRounds = new Set(['FT', 'AET', 'PENS']);
const resultFields = ['round', 'date', 'home', 'away', 'home_score', 'away_score', 'status', 'decision', 'winner'];
const decision = row => resultFields.map(field => row[field] ?? null);
const identity = name => String(name ?? '').toLowerCase().replace(/&/g, ' and ')
  .replace(/\b(football club|fc|afc|cfc)\b/g, '').replace(/[^a-z0-9]/g, '');
const allocation = row => [row.status, row.fixture_key ?? null, row.side ?? null, row.reason ?? null];

function verifiedDecisions(input) {
  const rows = [...Object.values(input.results ?? {}), ...Object.values(input.result_history ?? {}).flat()];
  return new Set(rows.filter(row => row?.source_url && decisionRounds.has(row.status))
    .map(row => JSON.stringify(decision(row))));
}

function classify(before, after, { sameInput, decisions, fixturesChanged, noActiveFixtures, activeFixtureKeys }) {
  if (!before || !after) return 'roster_regression';
  const oldPath = before.journey.map(item => decision(item.result));
  const newPath = after.journey.map(item => decision(item.result));
  const samePath = isDeepStrictEqual(before.journey, after.journey);
  const sameAllocation = isDeepStrictEqual(allocation(before), allocation(after));
  const sameCarrier = before.carrier === after.carrier;
  if (samePath && sameAllocation && sameCarrier) return 'unchanged';
  if (sameInput) return 'engine_regression';
  if (!isDeepStrictEqual(oldPath, newPath.slice(0, oldPath.length))) return 'historical_correction_review';
  const added = after.journey.slice(oldPath.length);
  let carrier = before.carrier;
  let previousDate = before.journey.at(-1)?.result.date ?? '';
  for (const item of added) {
    const row = item.result;
    if (!row.date || row.date < previousDate || !row.source_url || !decisions.has(JSON.stringify(decision(row))) ||
        ![row.home, row.away].some(club => identity(club) === identity(carrier))) return 'journey_review';
    // A drawn first leg may precede a decisive replay. Unlabelled legacy
    // penalty winners require explicit review.
    if (!Number.isInteger(row.home_score) || !Number.isInteger(row.away_score)) return 'journey_review';
    if (row.home_score !== row.away_score &&
        identity(row.winner) !== identity(row.home_score > row.away_score ? row.home : row.away)) return 'journey_review';
    if (row.winner && (row.home_score === row.away_score && !/pen/i.test(row.decision ?? '') ||
        ![row.home, row.away].some(club => identity(club) === identity(row.winner)))) {
      return 'journey_review';
    }
    carrier = row.winner || carrier;
    previousDate = row.date;
  }
  if (identity(carrier) !== identity(after.carrier)) return 'custody_regression';
  if (before.status !== 'unresolved' && after.status === 'unresolved') {
    if (added.length && noActiveFixtures) return 'verified_progression_no_active_fixture';
    return 'allocation_loss_review';
  }
  if (added.length && after.status === 'unresolved') return 'unresolved_progression_review';
  if (!sameAllocation && !fixturesChanged) return 'allocation_regression';
  if (added.length) {
    return isDeepStrictEqual(before.journey, after.journey.slice(0, oldPath.length))
      ? 'verified_progression' : 'progression_with_historical_metadata_review';
  }
  if (!samePath) return 'historical_metadata_review';
  if (!sameCarrier) return 'carrier_label_review';
  if (before.fixture_key && before.fixture_key === after.fixture_key && before.side !== after.side) {
    return 'allocation_regression';
  }
  if (after.fixture_key && activeFixtureKeys?.has(after.fixture_key) &&
      (!before.fixture_key || !activeFixtureKeys.has(before.fixture_key))) return 'verified_draw_or_fixture_update';
  return 'draw_or_fixture_change_review';
}

function originId(name, input) {
  // CCA-03E verified this season's entry in the authoritative result history.
  // Preserve the original engine label and use the corroborated entry only to
  // pair the two census records.
  if (name === 'Holmesdale FC' && input.season === '2026-27' &&
      (input.result_history?.['Petts Wood & Holmesdale'] ?? []).some(row =>
        row.round === 'Extra Preliminary Round' && row.date === '2026-08-08' &&
        identity(row.home) === 'pettswoodandholmesdale' && identity(row.away) === 'tootingandmitchamunited')) {
    return 'Petts Wood & Holmesdale FC';
  }
  return name;
}

const originKey = row => row.origin_id ?? row.origin;

function compareEngines(standalone, framed) {
  const right = new Map(framed.forward.map(row => [originKey(row), row]));
  return standalone.forward.flatMap(left => {
    const other = right.get(originKey(left));
    const differences = [
      ['origin_label', left.origin, other.origin],
      ['ordered_journey', left.journey, other.journey],
      ['carrier', left.carrier, other.carrier],
      ['allocation', allocation(left), allocation(other)],
    ].filter(([, a, b]) => !isDeepStrictEqual(a, b)).map(([field]) => field);
    return differences.length ? [{ origin: originKey(left), fields: differences,
      evidence_hold: Boolean(left.evidence_hold || other.evidence_hold) }] : [];
  });
}

function git(args) {
  return execFileSync('git', ['-C', __dirname, ...args], { maxBuffer: 32 * 1024 * 1024 });
}

function revision(ref) {
  return git(['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']).toString().trim();
}

async function census(refs, generatedAt, diagnostic) {
  const competitionRevision = revision(refs.input);
  const competition = git(['show', competitionRevision + ':competition.json']);
  const input = JSON.parse(competition);
  const engines = {};
  for (const [engine, sourcePath] of Object.entries(paths)) {
    const sourceRevision = revision(refs[engine]);
    const html = git(['show', sourceRevision + ':' + sourcePath]);
    const result = await scan({html, competitionBytes: competition, revision: sourceRevision,
      generatedAt, includeJourneys: true});
    for (const row of result.forward) {
      row.origin_id = originId(row.origin, input);
      if (row.status === 'unresolved' && input.season === evidenceHolds.season &&
          evidenceHolds.origins.includes(row.origin)) row.evidence_hold = evidenceHolds.note;
    }
    const byOrigin = new Map(result.forward.map(row => [row.origin, row]));
    for (const fixture of result.reverse) {
      fixture.conditional_home_origins = fixture.conditional_origins.filter(origin => byOrigin.get(origin).side === 'home');
      fixture.conditional_away_origins = fixture.conditional_origins.filter(origin => byOrigin.get(origin).side === 'away');
    }
    result.exceptions = result.forward.filter(row => row.status === 'unresolved');
    engines[engine] = { source_path: sourcePath, ...result };
  }
  const roster = engine => engine.forward.map(originKey).sort();
  if (engines.standalone.origin_count !== 651 ||
      new Set(roster(engines.standalone)).size !== 651 ||
      !isDeepStrictEqual(roster(engines.standalone), roster(engines.framed))) {
    throw new Error('The two engines must account for the same 651 eligible origins');
  }
  return { input, report: {
    schema_version: 1, mode: 'dual-engine-read-only', generated_at: generatedAt,
    diagnostic_revision: diagnostic.revision, diagnostic_sha256: diagnostic.checksums,
    competition: { revision: competitionRevision, path: 'competition.json', sha256: hash(competition),
      season: input.season, round: input.source_round, updated_at: input.updated_at },
    evidence_holds: evidenceHolds,
    engines,
    engine_differences: compareEngines(engines.standalone, engines.framed),
  } };
}

function competitionContent(input) {
  // Keep sync provenance and counts as evidence while ignoring clock-only updates.
  const { updated_at, ...content } = input;
  if (content.competition_sync) {
    const { synced_at, ...syncEvidence } = content.competition_sync;
    content.competition_sync = syncEvidence;
  }
  return content;
}

function compareBaseline(baseline, candidate) {
  const sameInput = isDeepStrictEqual(competitionContent(baseline.input), competitionContent(candidate.input));
  const decisions = verifiedDecisions(candidate.input);
  const comparisons = {};
  for (const engine of Object.keys(paths)) {
    const old = baseline.report.engines[engine];
    const next = candidate.report.engines[engine];
    const oldRows = new Map(old.forward.map(row => [originKey(row), row]));
    const newRows = new Map(next.forward.map(row => [originKey(row), row]));
    const fixturesChanged = !isDeepStrictEqual(baseline.input.fixtures, candidate.input.fixtures);
    const activeFixtureKeys = new Set(next.reverse.map(({fixture:f}) => JSON.stringify([f.round, f.home, f.away, f.date || ''])));
    const rows = [...new Set([...oldRows.keys(), ...newRows.keys()])].sort().map(origin => {
      const before = oldRows.get(origin);
      const after = newRows.get(origin);
      const classification = classify(before, after, {sameInput, decisions, fixturesChanged,
        noActiveFixtures: next.fixture_count === 0, activeFixtureKeys});
      return { origin, classification, before: before && { carrier: before.carrier, allocation: allocation(before) },
        after: after && { carrier: after.carrier, allocation: allocation(after) } };
    });
    const counts = {};
    for (const {classification} of rows) counts[classification] = (counts[classification] ?? 0) + 1;
    comparisons[engine] = {counts, changes: rows.filter(row => row.classification !== 'unchanged')};
  }
  return { same_competition_content: sameInput, baseline: {
    competition: baseline.report.competition,
    engines: Object.fromEntries(Object.entries(baseline.report.engines)
      .map(([name, report]) => [name, {revision: report.revision, sha256: report.clubfinder_sha256}])),
  }, engines: comparisons };
}

async function main() {
  const {values} = parseArgs({options: {
    revision: {type:'string', default:'HEAD'}, standalone: {type:'string'}, framed: {type:'string'},
    baseline: {type:'string'}, 'generated-at': {type:'string'},
  }});
  const diagnostic = { revision: revision('HEAD'), checksums: {
    assurance: hash(readFileSync(__filename)),
    shadow_runner: hash(readFileSync(require.resolve('./campaign_continuity_shadow.js'))),
  } };
  const generatedAt = new Date(values['generated-at'] ?? Date.now()).toISOString();
  const ref = values.revision;
  const candidate = await census({input:ref, standalone:values.standalone ?? ref, framed:values.framed ?? ref}, generatedAt, diagnostic);
  if (values.baseline) {
    const ref = values.baseline;
    const baseline = await census({input:ref, standalone:ref, framed:ref}, generatedAt, diagnostic);
    candidate.report.comparison = compareBaseline(baseline, candidate);
  }
  console.log(JSON.stringify(candidate.report, null, 2));
}

module.exports = {classify, compareBaseline, compareEngines, verifiedDecisions, originId, competitionContent};
if (require.main === module) main().catch(error => {
  console.error(error.stack);
  process.exitCode = 1;
});
