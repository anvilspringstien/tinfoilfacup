"""Fail-closed boundary for the exact reviewed CCA-02 and CCA-03E changes."""
import argparse
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'updater/patch_clubfinder_competition_logic.py'
OLD = r'''function canonicalClubKey(name){
  return String(name||'').toLowerCase()
    .replace(/&/g,' and ')
    .replace(/\b(association football club|football club)\b/g,' ')
    .replace(/\b(fc|afc|cfc)\b/g,' ')
    .replace(/[^a-z0-9]+/g,' ')
    .trim().replace(/\s+/g,' ');
}'''
NEW = r'''function canonicalClubKey(name){
  const key=String(name||'').toLowerCase()
    .replace(/&/g,' and ')
    .replace(/\b(association football club|football club)\b/g,' ')
    .replace(/\b(fc|afc|cfc)\b/g,' ')
    .replace(/[^a-z0-9]+/g,' ')
    .trim().replace(/\s+/g,' ');
  // CCA-02: 2026-27 FA draw abbreviation, evidenced by the Second Round
  // Notts County result and Third Round Crewe Alexandra v Notts C slot.
  return LIVE_COMPETITION_DATA?.season==='2026-27'&&key==='notts c'?'notts county':key;
}'''


CCA03_IDENTITY_BEFORE = 'function sameClubIdentity(a,b){return canonicalClubKey(a)===canonicalClubKey(b);}'
CCA03_IDENTITY_AFTER = r'''function competitionClubKey(name){
  const key=canonicalClubKey(name);
  const data=LIVE_COMPETITION_DATA;
  if(data?.season!=='2026-27')return key;
  switch(key){
    case 'bishop s cleeve':return 'bishops cleeve';
    case 'eastwood community':case 'eastwood town':return 'eastwood';
    case 'irlam':return 'irlam town';
    case 'millbrook hampshire':return 'millbrook';
    case 'pershore town 88':return 'pershore town';
    case 'sutton united birmingham':return 'sutton united west midlands';
    case 'holmesdale':{
      const rows=data.result_history?.['Petts Wood & Holmesdale'];
      if(Array.isArray(rows)&&rows.some(r=>r?.round==='Extra Preliminary Round'&&r.date==='2026-08-08'&&
        canonicalClubKey(r.home)==='petts wood and holmesdale'&&canonicalClubKey(r.away)==='tooting and mitcham united'))
        return 'petts wood and holmesdale';
    }
  }
  return key;
}
function sameClubIdentity(a,b){return canonicalClubKey(a)===canonicalClubKey(b);}
function competitionJourneyIdentity(origin){
  // Limit the reviewed mappings to the paths that need recovery. Existing
  // Campaigns retain their original historical row selection.
  if(competitionClubKey(origin.name)===canonicalClubKey(origin.name))return sameClubIdentity;
  return (a,b)=>competitionClubKey(a)===competitionClubKey(b);
}'''
CCA03_WINNER_BEFORE = "  return r.winner||'';"
CCA03_WINNER_AFTER = r'''  if(r.winner)return r.winner;
  // Reviewed legacy shootouts. Leave administrative and other incomplete
  // decisions for separate evidence and authority.
  if(LIVE_COMPETITION_DATA?.season==='2026-27'&&status==='FT'&&
    r.round==='Extra Preliminary Round Replay'&&r.date==='2026-08-11'&&hs===as){
    const home=canonicalClubKey(r.home),away=canonicalClubKey(r.away);
    if((home==='dearne and district'&&away==='runcorn town'&&hs===0&&r.decision==='pens 1-4')||
      (home==='nantwich town'&&away==='sporting khalsa'&&hs===1&&r.decision==='pens 5-6'))return r.away;
  }
  return '';'''
CCA03_REPLAY_BEFORE = "  return r.decision==='draw-replay'||(Number.isFinite(h)&&Number.isFinite(a)&&h===a&&!r.winner);"
CCA03_REPLAY_AFTER = "  return r.decision==='draw-replay'||(Number.isFinite(h)&&Number.isFinite(a)&&h===a&&!r.winner&&!(String(r.decision||'').startsWith('pens ')&&canonicalResultWinner(r)));"
CCA03_PATTERN_BEFORE = r'function sameClubIdentity\(a,b\)'
CCA03_PATTERN_AFTER = r'(?:function competitionClubKey\(name\)\{.*?\}\s*)?function sameClubIdentity\(a,b\)'
CCA03_PRODUCER_REPLAY = '\nold_replay = "  return r.decision===\'draw-replay\'||(Number.isFinite(h)&&Number.isFinite(a)&&h===a&&!r.winner);"\nnew_replay = "  return r.decision===\'draw-replay\'||(Number.isFinite(h)&&Number.isFinite(a)&&h===a&&!r.winner&&!(String(r.decision||\'\').startsWith(\'pens \')&&canonicalResultWinner(r)));"\nif text.count(old_replay)==1:\n    text=text.replace(old_replay,new_replay,1)\nelif text.count(new_replay)!=1:\n    raise SystemExit(\'ABORT: expected one replay decision boundary\')\n'
CCA03_BUILD = [('function buildJourney(origin){\n  let carrier=origin;', 'function buildJourney(origin){\n  const matches=competitionJourneyIdentity(origin);\n  let carrier=origin;'), ('const history=historicalResultsForClub(club);', 'const history=historicalResultsForClub(club,matches);'), ('sameClubIdentity(r.home,c.name)||sameClubIdentity(r.away,c.name)', 'matches(r.home,c.name)||matches(r.away,c.name)')]
CCA03_HISTORY = [('function historicalResultsForClub(club){', 'function historicalResultsForClub(club,matches=sameClubIdentity){'), ('!sameClubIdentity(r.home,club.name)&&!sameClubIdentity(r.away,club.name)', '!matches(r.home,club.name)&&!matches(r.away,club.name)')]
CCA03_RENDER = [('function tinFoilJourneyForRender(origin){\n  const journey=buildJourney(origin);', 'function tinFoilJourneyForRender(origin){\n  const journey=buildJourney(origin);\n  if(competitionJourneyIdentity(origin)!==sameClubIdentity)return journey;')]
CCA03_LOOKUP_ANCHOR = "text,n=lookup_pat.subn(lambda m:identity_block+' ',text,count=1)"
CCA03_PRESERVE_LAW2 = 'law2_ground_lookup = "  const s=LAW2_ORIGIN_LOCATIONS.find(g=>canonicalClubKey(g.name||g.club)===target);\\n  if(s)return s;\\n"\nif law2_ground_lookup in text:\n    identity_block = identity_block.replace("  if(g)return g;\\n", "  if(g)return g;\\n" + law2_ground_lookup, 1)\n'
CCA03_PRODUCER_ANCHOR = "if n!=1:raise SystemExit(f'ABORT: expected one club/ground lookup block, replaced {n}')"


def exact_replace(text, edits):
    for before, after in edits:
        if text.count(before) != 1:
            raise ValueError(f'Missing or duplicate reviewed CCA-03E anchor {before!r}')
        text = text.replace(before, after, 1)
    return text


def prove(original, proposed, source_before, source_after, competition_before, competition_after):
    if competition_before != competition_after:
        raise ValueError('Competition data changed')
    if source_before.count(NEW) == 1 and original.count(NEW) == 1:
        common = [(CCA03_IDENTITY_BEFORE, CCA03_IDENTITY_AFTER),
                  (CCA03_WINNER_BEFORE, CCA03_WINNER_AFTER)]
        expected_source = exact_replace(source_before, common + CCA03_BUILD + CCA03_HISTORY + [
            (CCA03_PATTERN_BEFORE, CCA03_PATTERN_AFTER),
            (r'function sameClubIdentity\(a,b\)\{.*?\}\s*', r'function sameClubIdentity\(a,b\)\{.*?\}\s*(?:function competitionJourneyIdentity\(origin\)\{.*?\}\s*)?'),
            (r'function historicalResultsForClub\(club\)', r'function historicalResultsForClub\(club(?:,matches=sameClubIdentity)?\)'),
            (CCA03_LOOKUP_ANCHOR, CCA03_PRESERVE_LAW2 + CCA03_LOOKUP_ANCHOR),
            (CCA03_PRODUCER_ANCHOR, CCA03_PRODUCER_ANCHOR + '\n' + CCA03_PRODUCER_REPLAY),
        ])
        expected_runtime = exact_replace(original, common + CCA03_BUILD + CCA03_HISTORY + CCA03_RENDER + [
            (CCA03_REPLAY_BEFORE, CCA03_REPLAY_AFTER),
        ])
        if source_after != expected_source or proposed != expected_runtime:
            raise ValueError('Competition logic exceeds exact reviewed CCA-03E changes')
        return
    if source_before.count(OLD) != 1 or source_after != source_before.replace(OLD, NEW, 1):
        raise ValueError('Governed source exceeds reviewed CCA-02 change')
    if original.count(OLD) != 1 or proposed != original.replace(OLD, NEW, 1):
        raise ValueError('Public runtime exceeds exact reviewed CCA-02 change')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', required=True)
    args = parser.parse_args()
    base = subprocess.check_output(['git', 'merge-base', args.base, 'HEAD'], cwd=ROOT, text=True).strip()
    def prior(path):
        return subprocess.check_output(['git', 'show', base + ':' + path], cwd=ROOT)
    def current(path):
        return (ROOT / path).read_bytes()
    prove(prior('clubfinder.html').decode(), current('clubfinder.html').decode(),
          prior(SOURCE).decode(), current(SOURCE).decode(),
          prior('competition.json'), current('competition.json'))
    print('Exact reviewed competition logic boundary: PASS')


if __name__ == '__main__':
    main()
