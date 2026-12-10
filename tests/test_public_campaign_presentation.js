const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

const html = fs.readFileSync(process.argv[2] || 'clubfinder.html', 'utf8');
const competition = JSON.parse(fs.readFileSync('competition.json', 'utf8'));
const secondRound = 'Second Round Proper';
const archive = competition.round_fixtures[secondRound];

function section(start, end) {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Missing section: ${start}`);
  return html.slice(from, to);
}

function scenario(result, fixtures = {}, archived = archive, replay = null) {
  const context = vm.createContext({
    resultFor: () => result,
    LIVE_COMPETITION_DATA: { fixtures, round_fixtures: { [result.round]: archived } },
    sameClubIdentity: (a, b) => a === b,
    canonicalClubKey: name => name.toLowerCase(),
    ROUND_META: {},
    FA_FIXTURES_URL: '',
    tinFoilVerifiedThameNextFixture: () => null,
    liveLookup: (_section, name) => fixtures[name],
    resolveLiveFixtureForCarrier: fixture => fixture,
    replayFixtureFor: () => replay,
    replayVenue: row => row.venue,
    resultTeamLine: () => 'Completed match',
    completedResultVenue: row => row.venue,
  });
  vm.runInContext(section('function nextRoundInfo(', 'function canonicalClubKey('), context);
  vm.runInContext(section('/* TIN_FOIL_NEXT_ROUND_INTEGRITY_BEGIN */', '/* TIN_FOIL_NEXT_ROUND_INTEGRITY_END */'), context);
  vm.runInContext(section('function completedResultDateLabel(', 'function fixtureVenue('), context);
  return context;
}

for (const [home, away, kickoff] of [
  ['Wimborne Town', 'Bradford City', '19:30'],
  ['Wycombe Wanderers', 'Milton Keynes Dons', '19:45'],
]) {
  const result = competition.result_history[home].find(row => row.round === secondRound && row.away === away);
  const fixture = archive.find(row => row.home === home && row.away === away);

  test(`${home}: authoritative completed kickoff`, () => {
    assert.equal(result.winner, away);
    assert.equal(scenario(result).currentDisplayFixture({ name: home }).kickoff, kickoff);
    assert.equal(scenario(result, { [home]: fixture }, []).currentDisplayFixture({ name: home }).kickoff, kickoff);
  });

  test(`${away}: previous round is excluded and current Third Round retained`, () => {
    assert.equal(scenario(result, { [away]: fixture }).nextRoundInfo({ name: away }).knownFixture, null);
    const next = scenario(result, competition.fixtures).nextRoundInfo({ name: away }).knownFixture;
    assert.equal(next.round, 'Third Round Proper');
    assert.ok(next.home === away || next.away === away);
  });
}

test('unsupported, conflicting and defaulted kickoff evidence displays TBC', () => {
  const fixture = archive[0];
  const result = { ...fixture, kickoff: undefined };
  const wrongDay = { ...fixture, date: '2026-12-01' };
  const roundDefault = { ...fixture, schedule_status: 'round_default' };
  for (const rows of [[], [wrongDay], [roundDefault], [fixture, { ...fixture, kickoff: '21:30' }]]) {
    assert.equal(scenario(result, {}, rows).currentDisplayFixture({}).kickoff, 'Kick-off TBC');
  }
  assert.equal(scenario({ ...result, kickoff: '20:00' }, {}, [fixture]).currentDisplayFixture({}).kickoff, '20:00');
});

test('a replay uses matching evidence and cannot borrow kickoff from a different tie', () => {
  const result = { home: 'Replay Home', away: 'Replay Away', date: '2027-01-12', round: 'Third Round Proper Replay' };
  const replay = { ...result, kickoff: '20:00' };
  assert.equal(scenario(result, {}, [], replay).currentDisplayFixture({}).kickoff, '20:00');
  assert.equal(scenario(result, {}, [], { ...replay, date: '2027-01-13' }).currentDisplayFixture({}).kickoff, 'Kick-off TBC');
  const future = { home: result.away, away: 'Future Club', round: 'Fourth Round Proper', date: '2027-02-06' };
  const next = scenario(result, { [result.away]: future }, []).nextRoundInfo({ name: result.away });
  assert.equal(next.knownFixture.away, 'Future Club');
});

test('Stats DOM reconciliation preserves the Campaign origin and repairs the Stats row', () => {
  const fixture = parent => ({ children: [], textContent: 'Wimborne Town (0) v (2) Bradford City',
    closest: () => parent });
  const campaign = fixture({});
  const stats = fixture(null);
  const updated = [];
  const context = vm.createContext({
    document: { querySelectorAll: () => [campaign, stats] },
    tinFoilStatsFixtureParts: () => true,
    tinFoilStatsFindRenderedRow: leaf => leaf,
    tinFoilStatsRepairRenderedRow: leaf => { updated.push(leaf); return true; },
  });
  vm.runInContext(section('function tinFoilRepairStatsCustodyRows(', 'function tinFoilStartStatsIntegrity('), context);
  assert.equal(context.tinFoilRepairStatsCustodyRows(), 1);
  assert.deepEqual(updated, [stats]);
});
