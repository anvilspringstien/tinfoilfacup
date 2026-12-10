#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));

assert.equal(report.schema_version, 1);
assert.equal(report.mode, 'dual-engine-read-only');
assert.match(report.competition.revision, /^[0-9a-f]{40}$/);
assert.match(report.competition.sha256, /^[0-9a-f]{64}$/);
for (const name of ['standalone', 'framed']) {
  const engine = report.engines[name];
  assert.match(engine.revision, /^[0-9a-f]{40}$/);
  assert.match(engine.clubfinder_sha256, /^[0-9a-f]{64}$/);
  assert.equal(engine.competition_sha256, report.competition.sha256);
  assert.equal(engine.origin_count, 651);
  assert.equal(new Set(engine.forward.map(row => row.origin_id)).size, 651);
  assert.equal(engine.forward.length, 651);
  assert.equal(engine.fixture_count, engine.reverse.length);
  assert.deepEqual(engine.exceptions, engine.forward.filter(row => row.status === 'unresolved'));
  assert.equal(engine.resolved_count + engine.conditional_count + engine.unresolved_count, 651);
  const rows = new Map(engine.forward.map(row => [row.origin, row]));
  const seen = new Set();
  for (const group of engine.reverse) {
    const fixture = group.fixture;
    const key = JSON.stringify([fixture.round, fixture.home, fixture.away, fixture.date || '']);
    const groups = [
      ['resolved', 'home', group.home_origins],
      ['resolved', 'away', group.away_origins],
      ['conditional', 'home', group.conditional_home_origins],
      ['conditional', 'away', group.conditional_away_origins],
    ];
    assert.equal(group.origin_count, groups.reduce((count, [, , origins]) => count + origins.length, 0));
    for (const [status, side, origins] of groups) {
      for (const origin of origins) {
        assert(!seen.has(origin), origin);
        seen.add(origin);
        assert.deepEqual([rows.get(origin).status, rows.get(origin).side, rows.get(origin).fixture_key],
          [status, side, key], origin);
      }
    }
  }
  assert.equal(seen.size, engine.resolved_count + engine.conditional_count);
}
assert.deepEqual(report.engines.standalone.forward.map(row => row.origin_id).sort(),
  report.engines.framed.forward.map(row => row.origin_id).sort());
console.log('Campaign continuity receipt contract PASS');
