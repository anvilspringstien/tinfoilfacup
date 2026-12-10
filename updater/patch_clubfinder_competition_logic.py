#!/usr/bin/env python3
from pathlib import Path
import re

ROOT=Path(__file__).resolve().parents[1]
P=ROOT/'clubfinder.html'
text=P.read_text(encoding='utf-8')

old_round="+'</strong> • '+esc(next.name)+"
new_round="+'</strong> • '+esc(k.round||next.name)+"
old_link='s.next.drawUrl'
new_link='s.next.fixturesUrl'

rc_old=text.count(old_round); rc_new=text.count(new_round)
lc_old=text.count(old_link); lc_new=text.count(new_link)
if rc_old==1 and rc_new==0:text=text.replace(old_round,new_round,1)
elif not (rc_old==0 and rc_new>=1):raise SystemExit(f'ABORT: unexpected round renderer state old={rc_old} new={rc_new}')
if lc_old==1:text=text.replace(old_link,new_link,1)
elif lc_old!=0:raise SystemExit(f'ABORT: unexpected drawUrl reference count {lc_old}')
if 's.next.drawUrl' in text:raise SystemExit('ABORT: drawUrl reference remains')
if "esc(k.round||next.name)" not in text:raise SystemExit('ABORT: live fixture round patch missing')

identity_block=r'''function canonicalClubKey(name){
  const key=String(name||'').toLowerCase()
    .replace(/&/g,' and ')
    .replace(/\b(association football club|football club)\b/g,' ')
    .replace(/\b(fc|afc|cfc)\b/g,' ')
    .replace(/[^a-z0-9]+/g,' ')
    .trim().replace(/\s+/g,' ');
  // CCA-02: 2026-27 FA draw abbreviation, evidenced by the Second Round
  // Notts County result and Third Round Crewe Alexandra v Notts C slot.
  return LIVE_COMPETITION_DATA?.season==='2026-27'&&key==='notts c'?'notts county':key;
}
function competitionClubKey(name){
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
}
function canonicalResultWinner(r){
  if(!r)return '';
  const status=String(r.status||'').toUpperCase();
  if(status==='VOID'||status==='VOIDED'||String(r.decision||'').toLowerCase()==='voided-replay-ordered')return '';
  // Scores observed before full time must never transfer custody.
  if(!/^(FT(?:\b|$)|AET$|AWARDED$|WALKOVER$|W\/O$)/.test(status))return '';
  if(!r.source_url)return '';
  const awarded=/^(AWARDED|WALKOVER|W\/O)$/.test(status);
  const advancement=r.decision==='next-round-fixture'&&r.evidence_fixture&&r.evidence_round&&r.home_score==null&&r.away_score==null;
  if(!awarded&&!advancement&&(!Number.isInteger(r.home_score)||!Number.isInteger(r.away_score)))return '';
  const hs=Number(r.home_score),as=Number(r.away_score);
  if(Number.isFinite(hs)&&Number.isFinite(as)&&hs!==as)return hs>as?r.home:r.away;
  if(r.decision==='draw-replay')return '';
  if(r.winner)return r.winner;
  // Reviewed legacy shootouts. Leave administrative and other incomplete
  // decisions for separate evidence and authority.
  if(LIVE_COMPETITION_DATA?.season==='2026-27'&&status==='FT'&&
    r.round==='Extra Preliminary Round Replay'&&r.date==='2026-08-11'&&hs===as){
    const home=canonicalClubKey(r.home),away=canonicalClubKey(r.away);
    if((home==='dearne and district'&&away==='runcorn town'&&hs===0&&r.decision==='pens 1-4')||
      (home==='nantwich town'&&away==='sporting khalsa'&&hs===1&&r.decision==='pens 5-6'))return r.away;
  }
  return '';
}
function sameSemanticResult(a,b){
  if(!a||!b)return false;
  return sameClubIdentity(a.home,b.home)&&sameClubIdentity(a.away,b.away)&&
    Number(a.home_score)===Number(b.home_score)&&Number(a.away_score)===Number(b.away_score)&&
    String(a.round||'')===String(b.round||'')&&String(a.decision||'')===String(b.decision||'');
}
function clubByDisplayName(name){
  if(!name)return null;
  const target=canonicalClubKey(name);
  return ELIGIBLE.find(c=>canonicalClubKey(c.name)===target)||null;
}
function groundByClubName(name){
  if(!name)return {};
  const target=canonicalClubKey(name);
  const g=GROUNDS.find(g=>canonicalClubKey(g.name||g.club)===target);
  if(g)return g;
  const c=ELIGIBLE.find(c=>canonicalClubKey(c.name)===target);
  if(c&&(c.ground||c.postcode))return c;
  return {};
}'''
lookup_pat=re.compile(r'(?:function canonicalClubKey\(name\)\{.*?\}\s*(?:function competitionClubKey\(name\)\{.*?\}\s*)?function sameClubIdentity\(a,b\)\{.*?\}\s*(?:function competitionJourneyIdentity\(origin\)\{.*?\}\s*)?(?:function canonicalResultWinner\(r\)\{.*?\}\s*)?(?:function sameSemanticResult\(a,b\)\{.*?\}\s*)?)?function clubByDisplayName\(name\)\{.*?\}\s*function groundByClubName\(name\)\{.*?\}\s*(?=function completedResultVenue)',re.S)
law2_ground_lookup = "  const s=LAW2_ORIGIN_LOCATIONS.find(g=>canonicalClubKey(g.name||g.club)===target);\n  if(s)return s;\n"
if law2_ground_lookup in text:
    identity_block = identity_block.replace("  if(g)return g;\n", "  if(g)return g;\n" + law2_ground_lookup, 1)
text,n=lookup_pat.subn(lambda m:identity_block+' ',text,count=1)
if n!=1:raise SystemExit(f'ABORT: expected one club/ground lookup block, replaced {n}')

old_replay = "  return r.decision==='draw-replay'||(Number.isFinite(h)&&Number.isFinite(a)&&h===a&&!r.winner);"
new_replay = "  return r.decision==='draw-replay'||(Number.isFinite(h)&&Number.isFinite(a)&&h===a&&!r.winner&&!(String(r.decision||'').startsWith('pens ')&&canonicalResultWinner(r)));"
if text.count(old_replay)==1:
    text=text.replace(old_replay,new_replay,1)
elif text.count(new_replay)!=1:
    raise SystemExit('ABORT: expected one replay decision boundary')


history_fn=r'''function historicalResultsForClub(club,matches=sameClubIdentity){
  const out=[];
  function add(r,round){
    if(!r||typeof r!=='object')return;
    const status=String(r.status||'').toUpperCase();
    if(status==='VOID'||status==='VOIDED'||String(r.decision||'').toLowerCase()==='voided-replay-ordered')return;
    if(!matches(r.home,club.name)&&!matches(r.away,club.name))return;
    if(!out.some(x=>sameSemanticResult(x.result,r)))out.push({round:round||r.round||club.entry_round||'FA Cup',result:r});
  }
  const f=club.fixture||{};
  if(club.entry_round==='Extra Preliminary Round'&&f.number!=null){
    add(EPR_RESULTS_BY_TIE[String(f.number)]||null,club.entry_round);
  }
  const hist=liveLookup('result_history',club.name);
  if(Array.isArray(hist))for(const r of hist)add(r,r&&r.round);
  /* Result-history alias buckets can be uneven after chronology repairs. Scan
     every canonical bucket for semantic participation, then deduplicate, so
     an incomplete exact-name bucket cannot hide an earlier tie. */
  const allHistory=(LIVE_COMPETITION_DATA&&LIVE_COMPETITION_DATA.result_history)||{};
  for(const arr of Object.values(allHistory)){
    if(!Array.isArray(arr))continue;
    for(const r of arr)add(r,r&&r.round);
  }
  add(liveLookup('results',club.name));
  if(!out.length){
    if(f.result&&typeof f.result==='object')add(f.result,club.entry_round||f.result.round);
    const key=String(club.name||'').replace(/\s+(FC|AFC|CFC)$/,'');
    add(CURRENT_RESULT_OVERRIDES[club.name]||CURRENT_RESULT_OVERRIDES[key]||null);
    add(liveLookup('results',club.name));
  }
  out.sort((a,b)=>resultSortValue(a.result)-resultSortValue(b.result));
  return out;
}'''
# A previously published next-round guard may sit between this function and
# buildJourney. Include it in the replacement boundary so the patcher can
# recover cleanly; the journey-integrity patch reinstalls the guard afterwards.
history_pat=re.compile(r'function historicalResultsForClub\(club(?:,matches=sameClubIdentity)?\)\{.*?\}\s*(?:/\* TIN_FOIL_NEXT_ROUND_INTEGRITY_BEGIN \*/.*?/\* TIN_FOIL_NEXT_ROUND_INTEGRITY_END \*/\s*)?(?=function buildJourney)',re.S)
text,n=history_pat.subn(lambda m:history_fn+' ',text,count=1)
if n!=1:raise SystemExit(f'ABORT: expected one historicalResultsForClub function, replaced {n}')

new_build=r'''function buildJourney(origin){
  const matches=competitionJourneyIdentity(origin);
  let carrier=origin;
  const breadcrumbs=[];
  function clubObjectForWinner(name,prior){
    return clubByDisplayName(name)||candidateClubByName(name)||{name:name,entry_round:(prior&&prior.entry_round)||'',fixture:{}};
  }
  function appendHistory(club){
    const history=historicalResultsForClub(club,matches);
    for(const item of history){
      if(!breadcrumbs.some(x=>sameSemanticResult(x.result,item.result)))breadcrumbs.push(item);
    }
  }
  function resolveCarrier(){
    let c=origin;
    const ordered=[...breadcrumbs].sort((a,b)=>resultSortValue(a.result)-resultSortValue(b.result));
    for(const item of ordered){
      const r=item.result||{};
      const participant=matches(r.home,c.name)||matches(r.away,c.name);
      const winner=canonicalResultWinner(r);
      if(participant&&winner&&!resultNeedsReplay(r))c=clubObjectForWinner(winner,c);
    }
    return c;
  }
  const seen=new Set();
  for(let hop=0;hop<20;hop++){
    appendHistory(carrier);
    const next=resolveCarrier();
    const key=canonicalClubKey(next.name);
    if(key===canonicalClubKey(carrier.name)&&seen.has(key)){carrier=next;break;}
    carrier=next;
    if(seen.has(key)){appendHistory(carrier);carrier=resolveCarrier();break;}
    seen.add(key);
  }
  appendHistory(carrier);
  carrier=resolveCarrier();
  const unique=[];
  for(const item of breadcrumbs){
    if(!unique.some(x=>sameSemanticResult(x.result,item.result)))unique.push(item);
  }
  unique.sort((a,b)=>resultSortValue(a.result)-resultSortValue(b.result));
  return {origin,carrier,breadcrumbs:unique};
}'''
journey_pat=re.compile(r'function buildJourney\(origin\)\{.*?\}\s*(?:/\* TIN_FOIL_NEXT_ROUND_INTEGRITY_BEGIN \*/.*?/\* TIN_FOIL_NEXT_ROUND_INTEGRITY_END \*/\s*)?function previousRoundsHtml',re.S)
text,n=journey_pat.subn(lambda m:new_build+' function previousRoundsHtml',text,count=1)
if n!=1:raise SystemExit(f'ABORT: expected one buildJourney function, replaced {n}')

old_known="const knownFixture=nf?resolveLiveFixtureForCarrier({home:nf.home,away:nf.away,date:nf.date,kickoff:nf.kickoff||'15:00',round:nf.round||nextName,conditional:!!nf.conditional},club):null;"
new_known="const knownFixture=nf?(()=>{const k=resolveLiveFixtureForCarrier({home:nf.home,away:nf.away,date:nf.date,kickoff:nf.kickoff||'15:00',round:nf.round||nextName,conditional:!!nf.conditional},club);if(nf.venue&&nf.venue.postcode&&!/TBC/i.test(String(nf.venue.postcode)))k.venue={...nf.venue};return k;})():null;"
if old_known in text:text=text.replace(old_known,new_known,1)
elif new_known not in text:raise SystemExit('ABORT: nextRoundInfo canonical venue boundary not found')

old_won="const won=r.winner&&sameClubIdentity(r.winner,club.name);"
new_won="const won=canonicalResultWinner(r)&&sameClubIdentity(canonicalResultWinner(r),club.name);"
if old_won in text:text=text.replace(old_won,new_won,1)
elif new_won not in text:raise SystemExit('ABORT: competitionState winner comparison not found')

old_layout='<div id="searchPanel"><input id="postcode" aria-label="UK postcode" placeholder="Enter Your Postcode" autocomplete="postal-code" maxlength="10"><button id="findBtn">Find My Club</button></div><div id="status"></div><div id="results"></div><div id="liveDataTools"><span id="liveDataBadge">Using embedded competition snapshot</span></div>'
new_layout='<div id="searchPanel"><input id="postcode" aria-label="UK postcode" placeholder="Enter Your Postcode" autocomplete="postal-code" maxlength="10"><button id="findBtn">Find My Club</button></div><div id="liveDataTools"><span id="liveDataBadge">Using embedded competition snapshot</span></div><div id="status"></div><div id="results"></div>'
if old_layout in text:text=text.replace(old_layout,new_layout,1)
elif new_layout not in text:raise SystemExit('ABORT: live-data line layout boundary not found')

old_badge="e.textContent='Competition data updated: '+w;"
new_badge="e.textContent='Clubfinder v7.6 — Competition data updated: '+w;"
identity_badge="e.textContent='Clubfinder v7.6 — Competition data updated: '+w+suffix;"
if old_badge in text:text=text.replace(old_badge,new_badge,1)
elif new_badge not in text and identity_badge not in text:raise SystemExit('ABORT: live-data badge text boundary not found')

old_fallback="}else e.textContent=LIVE_DATA_STATUS.message;"
new_fallback="}else e.textContent='Clubfinder v7.6 — '+LIVE_DATA_STATUS.message;"
identity_fallback="}else e.textContent='Clubfinder v7.6 — '+LIVE_DATA_STATUS.message+suffix;"
if old_fallback in text:text=text.replace(old_fallback,new_fallback,1)
elif new_fallback not in text and identity_fallback not in text:raise SystemExit('ABORT: live-data fallback boundary not found')

required=('function canonicalClubKey(','function canonicalResultWinner(','function sameSemanticResult(',"liveLookup('result_history',club.name)",'Object.values(allHistory)','const winner=canonicalResultWinner(r);','if(nf.venue&&nf.venue.postcode','Clubfinder v7.6 — Competition data updated: ','<div id="searchPanel"><input id="postcode" aria-label="UK postcode" placeholder="Enter Your Postcode" autocomplete="postal-code" maxlength="10"><button id="findBtn">Find My Club</button></div><div id="liveDataTools">')
for marker in required:
    if marker not in text:raise SystemExit(f'ABORT: required competition patch missing: {marker}')

P.write_text(text,encoding='utf-8')
print('CLUBFINDER COMPETITION PATCH: SUCCESS')
print('Decisive scorelines override contradictory legacy winner fields.')
print('Repeated result snapshots are deduplicated semantically.')
print('Canonical result_history is merged across alias buckets for journey traversal.')
print('Canonical live fixture venues are preserved by next-round rendering.')
print('Clubfinder v7.6 status line is positioned directly beneath the search panel.')
print('Ground records themselves: UNTOUCHED')
