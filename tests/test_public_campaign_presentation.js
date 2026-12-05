const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('clubfinder.html','utf8');

function section(start,end) {
    const a = html.indexOf(start);
    const b = html.indexOf(end,a+start.length);
    assert(a >= 0 && b > a,'Missing source section');
    return html.slice(a,b);
}

let fixture = null;
let result = null;
let repairs = 0;

const ctx = {
    sameClubIdentity: (a,b) => String(a).toLowerCase() === String(b).toLowerCase(),
    liveLookup: () => fixture,
    LIVE_COMPETITION_DATA: {round_fixtures:{}},
    resultFor: () => result,
    ROUND_META: {},
    FA_FIXTURES_URL: '',
    tinFoilVerifiedThameNextFixture: () => null,
    resolveLiveFixtureForCarrier: f => f,
    resultTeamLine: () => 'Completed match',
    completedResultDateLabel: r => r.date,
    completedResultVenue: () => ({}),
    tinFoilStatsFixtureParts: () => true,
    tinFoilStatsFindRenderedRow: leaf => leaf,
    tinFoilStatsRepairRenderedRow: () => { repairs++; return true; },
    document: {
        querySelectorAll: () => [
            {children:[],closest: () => ({})},
            {children:[],closest: () => null}
        ]
    }
};

vm.createContext(ctx);

vm.runInContext(section(
    'function nextRoundInfo(',
    'function canonicalClubKey('
),ctx);

vm.runInContext(section(
    'function tinFoilPublicCompletedKickoff(',
    'function fixtureVenue('
),ctx);

vm.runInContext(section(
    'function tinFoilRepairStatsCustodyRows(',
    'function tinFoilStartStatsIntegrity('
),ctx);

result = {
    home:'Wimborne Town',
    away:'Bradford City',
    round:'Second Round Proper',
    date:'2026-12-04'
};

fixture = {...result,kickoff:'19:30'};

assert.equal(ctx.currentDisplayFixture({}).kickoff,'19:30');
assert.equal(ctx.nextRoundInfo({name:'Bradford City'}).knownFixture,null);
console.log('PASS: Wimborne kickoff and completed fixture exclusion');

result = {...result,home:'Wycombe Wanderers',away:'Milton Keynes Dons'};
fixture = {...result,kickoff:'19:45'};
assert.equal(ctx.currentDisplayFixture({}).kickoff,'19:45');
console.log('PASS: Wycombe kickoff');

result = {...result,home:'Future Club A',away:'Future Club B'};
fixture = {...result,kickoff:'20:00'};
ctx.LIVE_COMPETITION_DATA.round_fixtures[result.round] = [fixture];

fixture = {...fixture,date:'2026-12-05',kickoff:'15:00'};
assert.equal(ctx.currentDisplayFixture({}).kickoff,'20:00');

ctx.LIVE_COMPETITION_DATA.round_fixtures = {};
assert.equal(ctx.currentDisplayFixture({}).kickoff,'Kick-off TBC');

fixture = {
    home:'Future Club B',
    away:'Future Club C',
    round:'Third Round Proper',
    date:'2027-01-09',
    kickoff:'15:00'
};

assert.equal(ctx.nextRoundInfo({name:'Future Club B'}).knownFixture.away,'Future Club C');
console.log('PASS: Future fixtures, archive recovery and unknown kickoff');

assert.equal(ctx.tinFoilRepairStatsCustodyRows(),1);
assert.equal(repairs,1);
console.log('PASS: Campaign card excluded from Stats repair');

console.log('PUBLIC CAMPAIGN PRESENTATION REGRESSION: PASS');
