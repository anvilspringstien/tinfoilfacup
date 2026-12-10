#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const report = JSON.parse(execFileSync(process.execPath,
  [path.join(root,'updater/campaign_continuity_shadow.js')],
  {cwd:root,encoding:'utf8',maxBuffer:16*1024*1024}));
assert.equal(report.mode,'shadow');
assert.equal(report.schema_version,1);
assert.match(report.revision,/^[a-f0-9]{40}$/);
for(const name of ['clubfinder_sha256','competition_sha256']) assert.match(report[name],/^[a-f0-9]{64}$/);
assert.ok(Number.isFinite(Date.parse(report.generated_at)));
assert.equal(report.forward.length,report.origin_count);
assert.equal(new Set(report.forward.map(x=>x.origin)).size,report.origin_count);
assert.equal(report.reverse.length,report.fixture_count);
assert.equal(report.resolved_count+report.conditional_count+report.unresolved_count,report.origin_count);
assert.equal(report.exceptions.length,report.unresolved_count);
const expected = new Map(report.forward.map(row=>[row.origin,row]));
const seen=new Set();
for(const row of report.reverse){
  const fixtureKey=JSON.stringify([row.fixture.round,row.fixture.home,row.fixture.away,row.fixture.date||'']);
  assert.equal(row.fixture.round,report.round);
  assert.equal(row.origin_count,row.home_origins.length+row.away_origins.length+row.conditional_origins.length);
  assert.equal(row.status,row.origin_count?'mapped':'zero_origin_unclassified');
  for(const [side,origins] of [['home',row.home_origins],['away',row.away_origins],['conditional',row.conditional_origins]]){
    for(const origin of origins){
      assert.ok(!seen.has(origin),'Duplicate reverse origin: '+origin);
      seen.add(origin);
      const f=expected.get(origin);
      assert.ok(f,'Unknown reverse origin: '+origin);
      assert.equal(f.fixture_key,fixtureKey);
      assert.equal(f.status,side==='conditional'?'conditional':'resolved');
      if(side!=='conditional')assert.equal(f.side,side);
    }
  }
}
assert.equal(seen.size,report.resolved_count+report.conditional_count);
for(const row of report.exceptions){
  assert.equal(expected.get(row.origin).status,'unresolved');
  assert.ok(row.reason);
  assert.ok(!seen.has(row.origin));
}
assert.equal(report.reverse.filter(x=>x.origin_count).length,report.mapped_fixture_count);
assert.equal(report.reverse.filter(x=>!x.origin_count).length,report.zero_origin_unclassified_count);
assert.equal(Object.values(report.exceptions_by_carrier).flat().length,report.unresolved_count);
if(process.argv.includes('--expect-dec8-baseline')){
  assert.equal(report.round,'Third Round Proper');
  assert.equal(report.origin_count,651);
  assert.equal(report.resolved_count,585);
  assert.equal(report.unresolved_count,66);
  assert.equal(report.conditional_count,0);
  assert.equal(report.fixture_count,32);
  assert.equal(report.mapped_fixture_count,11);
  assert.equal(report.zero_origin_unclassified_count,21);
  assert.equal(report.exceptions_by_carrier['Notts County'].length,56);
}
console.log('CAMPAIGN CONTINUITY SHADOW REPORT CONTRACT: PASS');
