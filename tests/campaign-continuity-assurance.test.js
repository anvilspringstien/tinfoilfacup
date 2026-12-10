'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {classify, verifiedDecisions, compareEngines, originId, competitionContent} = require('../updater/campaign_continuity_assurance');

const first = 'First Round Qualifying';
const second = 'Second Round Qualifying';
const thirdProper = 'Third Round Proper';
const fixture = (round, home, away) => JSON.stringify([round, home, away, '2026-12-12']);
const result = (overrides = {}) => ({
  round: first, date: '2026-09-05', home: 'Town FC', away: 'City',
  home_score: 0, away_score: 1, winner: 'City', status: 'FT',
  source_url: 'https://example.test/official-results', ...overrides,
});
const row = (overrides = {}) => ({
  origin: 'Town FC', carrier: 'Town FC', journey: [], status: 'resolved',
  fixture_key: fixture(first, 'Town FC', 'City'), side: 'home', ...overrides,
});
const run = (before, after, results = [], context = {}) => classify(before, after, {
  sameInput: false, fixturesChanged: true, noActiveFixtures: false,
  decisions: verifiedDecisions({result_history:{ Town: results }}),
  activeFixtureKeys: new Set(after?.fixture_key ? [after.fixture_key] : []),
  ...context,
});
const item = result => ({round:result.round,result});

test('sourced qualifying result extends the ordered path and transfers custody', () => {
  const match = result();
  const after = row({carrier:'City', journey:[item(match)],
    fixture_key:fixture(second,'Village','City'), side:'away'});
  assert.equal(run(row(),after,[match]),'verified_progression');
  assert.equal(run(row(),after,[]),'journey_review');
  assert.equal(run(row(),{...after,carrier:'Village'},[match]),'custody_regression');
  assert.equal(run(row(),after,[match],{sameInput:true}),'engine_regression');
});

test('a qualifying draw and sourced penalty replay retain chronological custody', () => {
  const draw = result({home_score:1,away_score:1,winner:'',decision:'draw-replay'});
  const replay = result({round:first+' Replay', date:'2026-09-08',
    home:'City',away:'Town FC',home_score:2,away_score:2,winner:'City',decision:'pens 5-4'});
  const next = row({carrier:'City', journey:[item(draw),item(replay)],
    fixture_key:fixture(second,'City','Village')});
  assert.equal(run(row(),next,[draw,replay]),'verified_progression');
  assert.equal(run(row(),{...next,journey:[item(replay),item(draw)]},[draw,replay]),'journey_review');
  const ambiguous = {...replay,decision:''};
  assert.equal(run(row(),{...next,journey:[item(draw),item(ambiguous)]},[draw,ambiguous]),'journey_review');
});

test('later-round entry and conditional resolution can be backed by a new draw', () => {
  const waiting = row({carrier:'League Club',status:'unresolved',fixture_key:null,side:null});
  const conditional = {...waiting,status:'conditional',side:'home',
    fixture_key:fixture(thirdProper,'League Club','City or Village')};
  const confirmed = {...conditional,status:'resolved',fixture_key:fixture(thirdProper,'League Club','City')};
  assert.equal(run(waiting,conditional),'verified_draw_or_fixture_update');
  assert.equal(run(conditional,confirmed),'verified_draw_or_fixture_update');
  assert.equal(run(confirmed,{...confirmed,side:'away'}),'allocation_regression');
  assert.equal(run(confirmed,waiting),'allocation_loss_review');
});

test('a decided tie awaiting its draw needs both chronology and a genuinely empty catalogue', () => {
  const match = result();
  const pending = row({carrier:'City',status:'unresolved',fixture_key:null,side:null,journey:[item(match)]});
  assert.equal(run(row(),pending,[match],{noActiveFixtures:true}),'verified_progression_no_active_fixture');
  assert.equal(run(row(),pending,[match]),'allocation_loss_review');
});

test('authoritative historical corrections are surfaced for review and stale input is rejected', () => {
  const before = row({journey:[item(result())],carrier:'City'});
  const corrected = result({home_score:2,away_score:1,winner:'Town FC'});
  const after = row({journey:[item(corrected)]});
  assert.equal(run(before,after,[corrected]),'historical_correction_review');
  assert.equal(run(before,after,[corrected],{sameInput:true}),'engine_regression');
  const annotated = {...before,journey:[item({...result(),venue:{postcode:'AB1 2CD'}})]};
  assert.equal(run(before,annotated), 'historical_metadata_review');
  assert.equal(run(before,undefined),'roster_regression');
});

test('engine comparison records evidence-held differences without inventing an exit', () => {
  const left = row();
  const right = row({status:'unresolved',reason:'no_next_fixture',fixture_key:null,side:null,
    evidence_hold:'FA confirmation pending'});
  assert.deepEqual(compareEngines({forward:[left]},{forward:[right]}),[
    {origin:'Town FC',fields:['allocation'],evidence_hold:true},
  ]);
});


test('the reviewed Holmesdale entry is paired only with season-specific canonical evidence', () => {
  const history = {'Petts Wood & Holmesdale':[result({round:'Extra Preliminary Round',
    date:'2026-08-08',home:'Petts Wood & Holmesdale',away:'Tooting and Mitcham United'})]};
  const canonical = {season:'2026-27',result_history:history};
  assert.equal(originId('Holmesdale FC',canonical),'Petts Wood & Holmesdale FC');
  assert.equal(originId('Holmesdale FC',{...canonical,season:'2027-28'}),'Holmesdale FC');
  assert.equal(originId('Holmesdale FC',{...canonical,result_history:{}}),'Holmesdale FC');
  assert.equal(originId('Holmesdale United',canonical),'Holmesdale United');
});


test('publication and sync timestamps cannot turn an engine regression into progression', () => {
  const prior = {updated_at:'prior', competition_sync:{synced_at:'prior', source:'FA'}, fixtures:{}};
  const current = {updated_at:'later', competition_sync:{synced_at:'later', source:'FA'}, fixtures:{}};
  assert.deepEqual(competitionContent(prior), competitionContent(current));
  assert.notDeepEqual(competitionContent(prior),
    competitionContent({...current,competition_sync:{...current.competition_sync,source:'BBC'}}));
  assert.equal(prior.competition_sync.synced_at,'prior');
});
