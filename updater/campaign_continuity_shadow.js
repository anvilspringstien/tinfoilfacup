#!/usr/bin/env node
const fs=require('fs');
const crypto=require('crypto');
const {execFileSync}=require('child_process');
const vm=require('vm');
const path=require('path');
const ROOT=path.resolve(__dirname,'..');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');

async function scan({html,competitionBytes,revision,generatedAt,includeJourneys=false}){
  const competition=JSON.parse(competitionBytes);
  const scripts=[...String(html).matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).join('\n');
  if(!scripts.trim())throw new Error('No inline Clubfinder JavaScript found');
  function nodeStub(){return {value:'',textContent:'',innerHTML:'',style:{},disabled:false,addEventListener(){},focus(){},setAttribute(){},removeAttribute(){},appendChild(){},remove(){},insertAdjacentElement(){},classList:{add(){},remove(){}}}}
  const elements=new Proxy({}, {get:(o,k)=>o[k]||(o[k]=nodeStub())});
  const documentStub={readyState:'complete',getElementById(id){return elements[id]},querySelector(){return nodeStub()},querySelectorAll(){return []},createElement(){return nodeStub()},addEventListener(){},body:nodeStub()};
  const fetchCalls=[];
  const sandbox={console,document:documentStub,MutationObserver:undefined,localStorage:{getItem(){return null},setItem(){},removeItem(){}},navigator:{},location:{href:'https://example.test/clubfinder.html'},URL,URLSearchParams,TextEncoder,TextDecoder,setTimeout,clearTimeout,fetchCalls,fetch:async(url,opts={})=>{fetchCalls.push({url:String(url),opts});if(String(url).includes('competition.json'))return {ok:true,json:async()=>competition,text:async()=>JSON.stringify(competition)};throw new Error('Unexpected network request: '+url)}};
  sandbox.window=sandbox;sandbox.globalThis=sandbox;vm.createContext(sandbox);
  const auditInputs={revision,clubfinder_sha256:hash(html),competition_sha256:hash(competitionBytes),generated_at:generatedAt};
  const assertions = `
  (async()=>{
    if(await refreshCompetitionData(false)!==true)throw new Error('Engine did not load the canonical competition feed');
    const request=fetchCalls.find(x=>x.url.includes('competition.json'));
    if(!request||request.opts.cache!=='no-store'||!/[?&]t=\\d+/.test(request.url)||LIVE_COMPETITION_DATA!==auditCompetition)throw new Error('Canonical data was not loaded by the normal refresh path');
    const round=auditCompetition.source_round;
    const key=f=>JSON.stringify([f.round,f.home,f.away,f.date||'']);
    const fixtures=[...new Map(Object.values(auditCompetition.fixtures||{}).map(f=>[key(f),f])).values()];
    if(!round||fixtures.length!==Number(auditCompetition.source_tie_count)||fixtures.some(f=>f.round!==round||!f.home||!f.away))throw new Error('Invalid active fixture catalogue');
    const reverse=fixtures.map(f=>({fixture:f,home_origins:[],away_origins:[],conditional_origins:[]}));
    const exceptions=[],forward=[];
    const originIds=new Set();
    const same=(a,b)=>!!a&&!!b&&sameClubIdentity(a,b);
    const sideMatches=(carrier,side)=>String(side||'').split(/\\s+or\\s+/i).some(name=>same(carrier,name));
    for(const origin of ELIGIBLE){
      if(originIds.has(origin.name))throw new Error('Duplicate origin: '+origin.name);
      originIds.add(origin.name);
      const journey=buildJourney(origin);
      const carrier=(journey.carrier||origin).name;
      const info=nextRoundInfo(journey.carrier||origin);
      const next=info?.knownFixture;
      const matches=next&&next.round===round?fixtures.map((f,i)=>({f,i})).filter(({f})=>f.date===next.date&&String(f.home||'').split(/\\s+or\\s+/i).some(n=>sideMatches(n,next.home))&&String(f.away||'').split(/\\s+or\\s+/i).some(n=>sideMatches(n,next.away))):[];
      const last=journey.breadcrumbs?.at(-1)?.result||null;
      const row={origin:origin.name,carrier,expected_round:info?.name||null,last_result:last&&{home:last.home,away:last.away,round:last.round,date:last.date,status:last.status,decision:last.decision,source_url:last.source_url}};
      if(includeJourneys)row.journey=journey.breadcrumbs||[];
      if(matches.length===1){
        const {f,i}=matches[0];
        const home=sideMatches(carrier,f.home),away=sideMatches(carrier,f.away);
        if(home!==away){
          const conditional=!!next.conditional||!!f.conditional||/\\s+or\\s+/i.test(f.home+' '+f.away);
          row.fixture_key=key(f);row.side=home?'home':'away';row.status=conditional?'conditional':'resolved';
          reverse[i][conditional?'conditional_origins':home?'home_origins':'away_origins'].push(origin.name);
          forward.push(row);continue;
        }
      }
      row.status='unresolved';
      row.reason=!next?'no_next_fixture':next.round!==round?'round_mismatch':matches.length!==1?'fixture_missing_or_ambiguous':'carrier_not_on_unique_side';
      row.reported_fixture=next||null;
      exceptions.push(row);forward.push(row);
    }
    const resolved=forward.filter(x=>x.status==='resolved').length;
    const conditional=forward.filter(x=>x.status==='conditional').length;
    const reverseTotal=reverse.reduce((sum,x)=>sum+x.home_origins.length+x.away_origins.length+x.conditional_origins.length,0);
    if(resolved+conditional+exceptions.length!==ELIGIBLE.length||reverseTotal!==resolved+conditional)throw new Error('Forward/reverse accounting mismatch');
    for(const row of reverse){
      row.origin_count=row.home_origins.length+row.away_origins.length+row.conditional_origins.length;
      row.status=row.origin_count?'mapped':'zero_origin_unclassified';
    }
    const byCarrier={};
    for(const row of exceptions)(byCarrier[row.carrier]??=[]).push(row.origin);
    const report={schema_version:1,mode:'shadow',...auditInputs,season:auditCompetition.season,round,origin_count:ELIGIBLE.length,resolved_count:resolved,conditional_count:conditional,unresolved_count:exceptions.length,fixture_count:fixtures.length,mapped_fixture_count:reverse.filter(x=>x.origin_count).length,zero_origin_unclassified_count:reverse.filter(x=>!x.origin_count).length,administrative_exits_verified:0,exceptions_by_carrier:byCarrier,forward,reverse,exceptions};
    return JSON.stringify(report);
  })();`;
  sandbox.auditInputs=auditInputs;sandbox.auditCompetition=competition;
  sandbox.includeJourneys=includeJourneys;
  return JSON.parse(await vm.runInContext(scripts+'\n'+assertions,sandbox,{filename:'clubfinder.html'}));
}

module.exports={scan,hash};
if(require.main===module){
  scan({
    html:fs.readFileSync(path.join(ROOT,'clubfinder.html'),'utf8'),
    competitionBytes:fs.readFileSync(path.join(ROOT,'competition.json')),
    revision:execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim(),
    generatedAt:new Date().toISOString()
  }).then(report=>console.log(JSON.stringify(report,null,2))).catch(error=>{
    console.error(error.stack);process.exitCode=1;
  });
}
