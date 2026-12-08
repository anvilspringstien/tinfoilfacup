#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const baselinePath=process.argv[2];
if(!baselinePath)throw Error('Supply the accepted CCA-01 baseline JSON path');
const before=JSON.parse(fs.readFileSync(baselinePath,'utf8').replace(/^\uFEFF/,''));
const after=JSON.parse(execFileSync(process.execPath,[path.join(__dirname,'campaign_continuity_shadow.js')],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024}));
assert.equal(before.revision,'11c28520c1b67663e232bd17b4c43dfb1d5b7ca4');
assert.equal(before.season,'2026-27');
assert.equal(after.season,before.season);
assert.equal(after.competition_sha256,before.competition_sha256);
assert.equal(before.resolved_count,585);
assert.equal(after.resolved_count,641);
assert.equal(after.unresolved_count,10);
assert.equal(after.origin_count,651);
assert.equal(after.fixture_count,32);
assert.equal(after.conditional_count,0);
const prior=new Map(before.forward.map(x=>[x.origin,x]));
const next=new Map(after.forward.map(x=>[x.origin,x]));
assert.equal(prior.size,651);assert.equal(next.size,651);
let recovered=0;
for(const [name,a] of prior){
  const b=next.get(name);assert.ok(b,name);
  assert.equal(b.carrier,a.carrier,name);
  assert.deepEqual(b.last_result,a.last_result,name);
  if(a.status==='resolved'){
    assert.equal(b.status,a.status,name);
    assert.equal(b.fixture_key,a.fixture_key,name);
    assert.equal(b.side,a.side,name);
  }else if(a.carrier==='Notts County'){
    assert.equal(b.status,'resolved',name);
    assert.equal(b.side,'away',name);
    assert.equal(JSON.parse(b.fixture_key)[2],'Notts C',name);
    recovered++;
  }else assert.equal(b.status,a.status,name);
}
assert.equal(recovered,56);
const tie=after.reverse.find(x=>x.fixture.home==='Crewe Alexandra'&&x.fixture.away==='Notts C');
assert.ok(tie);
assert.equal(tie.home_origins.length,36);
assert.equal(tie.away_origins.length,56);
assert.equal(tie.origin_count,92);
const html=fs.readFileSync(path.join(root,'clubfinder.html'),'utf8');
const source=html.match(/function canonicalClubKey\(name\)\{[\s\S]*?\n\}/g);
assert.equal(source?.length,1);
const context=vm.createContext({LIVE_COMPETITION_DATA:{season:'2026-27'}});
vm.runInContext(source[0],context);
assert.equal(context.canonicalClubKey('Notts C'),'notts county');
assert.notEqual(context.canonicalClubKey('Notts C'),context.canonicalClubKey('Nottingham Forest'));
context.LIVE_COMPETITION_DATA.season='2027-28';
assert.equal(context.canonicalClubKey('Notts C'),'notts c');
console.log('CCA-02 NOTTS COUNTY CONTINUITY REGRESSION: PASS (56 recovered; 641/651; no existing allocations or custodians changed)');
