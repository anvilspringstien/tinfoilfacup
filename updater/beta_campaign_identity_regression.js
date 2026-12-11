#!/usr/bin/env node
const fs=require('fs');
const vm=require('vm');
const path=require('path');

const ROOT=path.resolve(__dirname,'..');
const introSource=fs.readFileSync(path.join(ROOT,'beta/campaign-introductions.js'),'utf8');
const html=fs.readFileSync(path.join(ROOT,'beta','clubfinder-beta.html'),'utf8');
const reportImages=[...html.matchAll(/assets\/stats-report\/[a-z0-9-]+[.](?:png|webp)/g)].map(m=>m[0]);
if(reportImages.length!==7||new Set(reportImages).size!==7)throw new Error('BETA Stats: report assets missing from renderer');
for(const url of reportImages){
  const bytes=fs.readFileSync(path.join(ROOT,'beta',url));
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const webp=bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
  if(!png&&!webp)throw new Error('BETA Stats: missing or invalid report image '+url);
}
const competition=JSON.parse(fs.readFileSync(path.join(ROOT,'competition.json'),'utf8'));
const liteRoute=fs.readFileSync(path.join(ROOT,'beta','stats-beta.html'),'utf8');
const liteScripts=[...liteRoute.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
const liteScript=liteScripts.find(script=>script.includes('tffc.stats-fast-open.v1'));
if(!liteScript)throw new Error('BETA fast Stats: tiny route script missing');
if(!liteRoute.includes('content="width=980"')||
   !liteRoute.includes('source.tinFoilRenderStatsFromOpener(window)')||
   !liteRoute.includes('source.location.origin===window.location.origin')||
   !liteRoute.includes('sessionStorage.removeItem(marker)')||
   !liteRoute.includes('window.location.replace(canonical)'))
  throw new Error('BETA fast Stats: opener, wide page, refresh or fallback guard missing');

const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).join('\n');
if(!scripts.trim())throw new Error('No inline Clubfinder JavaScript found');
if(!html.includes('maxlength="20"'))throw new Error('BETA identity regression: pigeon-name 20-character cap drifted');
if(!html.includes('class="campaign-call-sign"')||!html.includes('class="campaign-pigeon-name"'))throw new Error('BETA mobile regression: identity must have separate Call Sign and Pigeon Name rows');
if(!html.includes('.campaign-pigeon-name{display:flex;align-items:baseline;flex-wrap:wrap;'))throw new Error('BETA mobile regression: phone name row must wrap instead of clipping');
if(!html.includes('.campaign-pigeon-name .pigeon-name-input{display:block;flex:1 1 205px;'))throw new Error('BETA mobile regression: phone name input must use available width');
// Stats shares Clubfinder's URL but NOT its narrow phone viewport: the original
// zoomable 790px certificate must keep Safari's wide layout on reload.
if(!html.includes(`document.querySelector('meta[name="viewport"]').setAttribute('content','width=980')`))
  throw new Error('BETA Stats viewport: refresh route must switch to the original wide report layout');
if(!html.includes('const doc=\'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=980">'))
  throw new Error('BETA Stats viewport: regenerated certificate must own a wide viewport');
if(!html.includes('.campaign-identity-band{margin:0 0 4px;padding:13px 16px 14px;border-bottom:1px solid #d40000;text-align:left;white-space:normal;overflow-wrap:anywhere;-webkit-text-size-adjust:100%;text-size-adjust:100%}'))throw new Error('BETA identity regression: Stats identity top-gap/nowrap contract drifted');
if(!html.includes('@media screen and (max-width:650px),screen and (max-device-width:650px){.campaign-identity-band{padding:11px 10px;white-space:normal;overflow-wrap:anywhere}.campaign-identity-label{font-size:8pt}.campaign-identity-value{font-size:9pt;letter-spacing:0;overflow-wrap:anywhere}.campaign-identity-name-row{display:flex;align-items:baseline;flex-wrap:nowrap;gap:0 5px;margin-top:4px;min-width:0}.campaign-identity-name-row .campaign-identity-separator{display:none}.campaign-identity-name-row .campaign-identity-label{flex:0 0 auto;white-space:nowrap}.campaign-identity-name-row .campaign-identity-value{flex:1 1 auto;min-width:0;white-space:normal;overflow-wrap:anywhere}}'))throw new Error('BETA iPhone Stats: narrowly scoped phone identity wrapping rule missing');
if(!html.includes('class="campaign-identity-name-row"')||!html.includes('class="campaign-identity-separator" aria-hidden="true"'))throw new Error('BETA iPhone Stats: Pigeon Name label/value must be grouped for a two-line identity');
if(html.includes('.campaign-identity-band .campaign-identity-label:nth-of-type(3){display:block'))throw new Error('BETA iPhone Stats: obsolete forced label-only line break returned');
if(!html.includes('.campaign-identity-label{display:inline;font-stretch:condensed;font-family:Arial Narrow,Arial,Helvetica,sans-serif;font-size:9pt'))throw new Error('BETA identity regression: Stats identity label sizing drifted');
if(!html.includes('.campaign-identity-value{display:inline;font-stretch:condensed;font-family:Arial Narrow,Arial,Helvetica,sans-serif;font-size:10pt'))throw new Error('BETA identity regression: Stats identity value sizing drifted');
if(!html.includes("'petts wood & holmesdale|windsor & eton':{ground:'The New Inn Stadium',postcode:'BR2 8HQ'"))throw new Error('BETA parity regression: Petts Wood historical venue override missing');
if(!html.includes('Pigeon Miles Flown:'))throw new Error('BETA parity regression: canonical Pigeon Miles Flown wording missing');
if(!html.includes("certEsc(dateLabel(next.date))"))throw new Error('BETA Stats regression: round-only IF THROUGH date bypasses human date formatter');
if(html.includes("certEsc(next.date||'Date TBC')"))throw new Error('BETA Stats regression: raw ISO IF THROUGH date formatter returned');
if(html.includes('Pigeon Miles Travelled:')||html.includes('Pigeon Miles Traveled:'))throw new Error('BETA parity regression: retired Pigeon Miles travel wording returned');
if(!html.includes('Pigeon<br><span style="white-space:nowrap">Miles Flown</span>'))throw new Error('BETA parity regression: At-a-Glance Pigeon Miles Flown label drifted');

function nodeStub(){
  return {
    value:'',textContent:'',innerHTML:'',hidden:false,dataset:{},style:{},disabled:false,
    children:[],parentElement:null,
    addEventListener(){},focus(){},scrollIntoView(){},setAttribute(){},removeAttribute(){},appendChild(){},remove(){},insertAdjacentElement(){},
    querySelectorAll(){return []},classList:{add(){},remove(){}}
  };
}
const elements=new Proxy({}, {get:(o,k)=>o[k]||(o[k]=nodeStub())});
const documentStub={
  readyState:'complete',
  activeElement:null,
  getElementById(id){return elements[id]},
  querySelector(){return nodeStub()},
  querySelectorAll(){return []},
  createElement(){return nodeStub()},
  addEventListener(){},
  removeEventListener(){},
  body:nodeStub(),
  open(){certificateHtml='';},
  write(chunk){certificateHtml+=String(chunk)},
  close(){}
};
const localStore={};
const sessionStore={};
let counterIncrementCalls=0;
let certificateHtml='';
const popupRoutes=[];
const popupHistory=[];
const popupFallbacks=[];
let competitionFetchCalls=0;
function popupStub(){
  const doc={
    open(){certificateHtml='';},
    write(s){certificateHtml+=String(s)},
    writeln(s){certificateHtml+=String(s)+'\n'},
    close(){},
    body:{innerHTML:''},
    documentElement:{innerHTML:''}
  };
  return {
    document:doc,closed:false,focus(){},print(){},close(){this.closed=true},
    history:{replaceState(_state,_title,url){popupHistory.push(String(url))}},
    location:{replace(url){popupFallbacks.push(String(url))}}
  };
}
const coords={
  'HP70EJ':{latitude:51.676,longitude:-0.607},
  'OX296SL':{latitude:51.807,longitude:-1.407},
  'SL43DR':{latitude:51.482,longitude:-0.612},
  'BR28HQ':{latitude:51.384,longitude:0.022},
  'BN237QH':{latitude:50.796,longitude:0.323}
};
function postcodeFromUrl(url){
  const s=decodeURIComponent(String(url));
  const m=s.match(/\/postcodes\/([^?/#]+)/i);
  return m?String(m[1]).replace(/\s+/g,'').toUpperCase():'';
}
const locationHistory=['https://anvilspringstien.github.io/tinfoilfacup/beta/clubfinder-beta.html'];
const locationStub={
  href:locationHistory[0],
  replace(url){this.href=String(url);locationHistory[locationHistory.length-1]=this.href;},
  setHref(url){this.href=String(url);locationHistory.push(this.href);}
};
const sandbox={
  console,process,html,introSource,document:documentStub,MutationObserver:undefined,
  localStorage:{
    getItem:k=>localStore[k]??null,
    setItem:(k,v)=>{localStore[k]=String(v)},
    removeItem:k=>delete localStore[k]
  },
  sessionStorage:{
    getItem:k=>sessionStore[k]??null,
    setItem:(k,v)=>{sessionStore[k]=String(v)},
    removeItem:k=>delete sessionStore[k]
  },
  requestAnimationFrame:fn=>fn(),scrollY:128,scrollTo(){},
  navigator:{},location:locationStub,URL,URLSearchParams,TextEncoder,TextDecoder,setTimeout,clearTimeout,
  open:url=>{popupRoutes.push(String(url??''));return popupStub()},
  getCertificateHtml:()=>certificateHtml,
  getPopupRoutes:()=>JSON.stringify(popupRoutes),
  getPopupHistory:()=>JSON.stringify(popupHistory),
  getPopupFallbacks:()=>JSON.stringify(popupFallbacks),
  getCompetitionFetchCalls:()=>competitionFetchCalls,
  getCounterIncrementCalls:()=>counterIncrementCalls,
  getLocalStoreSnapshot:()=>JSON.stringify(localStore),
  getSessionStoreSnapshot:()=>JSON.stringify(sessionStore),
  getLocationHistory:()=>JSON.stringify(locationHistory),
  fetch:async(url)=>{
    const s=String(url);
    if(s.includes('counter-config.json'))return {ok:true,status:200,json:async()=>({increment_url:'https://counter.test/increment'})};
    if(s==='https://counter.test/increment'||s==='https://tffac-clubfinder-counter.anvilspringstien.workers.dev/increment'){
      counterIncrementCalls++;
      return {ok:true,status:200,json:async()=>({number:9842})};
    }
    if(s.includes('competition.json')){competitionFetchCalls++;return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(competition)),text:async()=>JSON.stringify(competition)};}
    if(/postcodes\//i.test(s)){
      const pc=postcodeFromUrl(s),known=coords[pc];
      if(known)return {ok:true,status:200,json:async()=>({status:200,result:known})};
      // The product accepts any valid venue postcode via postcodes.io. Keep the
      // regression deterministic without teaching it each future ground.
      if(/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(pc)){
        let h=0;for(const ch of pc)h=(h*33+ch.charCodeAt(0))>>>0;
        const synthetic={latitude:49.5+(h%9000)/1000,longitude:-7.5+((h>>>8)%9500)/1000};
        return {ok:true,status:200,json:async()=>({status:200,result:synthetic})};
      }
      return {ok:false,status:404,json:async()=>({status:404,result:null})};
    }
    throw new Error('Unexpected network request in production UI regression: '+s);
  }
};
sandbox.window=sandbox;
sandbox.globalThis=sandbox;
vm.createContext(sandbox);

const assertions=`
(async()=>{
  if(typeof refreshCompetitionData==='function')await refreshCompetitionData(false);
  const same=(a,b)=>typeof sameClubIdentity==='function'?sameClubIdentity(a,b):String(a||'')===String(b||'');
  const origin=ELIGIBLE.find(c=>same(c.name,'Amersham Town'));
  if(!origin)throw new Error('BETA identity regression: Amersham origin missing');

  // BETA must consume the same canonical historical venue and mileage truth as production.
  const parityJourney=buildJourney(origin),parityCrumbs=parityJourney.breadcrumbs||[];
  const petts=parityCrumbs.find(x=>{const r=x.result||{};return /First Round Qualifying/i.test(r.round||'')&&same(r.home,'Petts Wood & Holmesdale')&&same(r.away,'Windsor & Eton')});
  if(!petts)throw new Error('BETA parity regression: Petts Wood & Holmesdale v Windsor & Eton breadcrumb missing');
  const pettsVenue=completedResultVenue(petts.result);
  if(!/New Inn Stadium/i.test(String(pettsVenue.ground||''))||String(pettsVenue.postcode||'').replace(/\\s+/g,'').toUpperCase()!=='BR28HQ'){
    throw new Error('BETA parity regression: canonical Petts Wood venue wrong: '+JSON.stringify(pettsVenue));
  }
  const pigeon=await tinFoilPigeonMilesForStats(parityCrumbs,'HP7 0EJ',completedResultVenue);
  if(pigeon.miles===null||!Number.isFinite(Number(pigeon.miles))||Number(pigeon.miles)<=0||/Awaiting venue location/i.test(String(pigeon.display||''))){
    throw new Error('BETA parity regression: Amersham Pigeon Miles unresolved/zero: '+JSON.stringify(pigeon));
  }
  const snapshotSource=String(tinFoilChallengeStatsSnapshot);
  if(!snapshotSource.includes('const v=completedResultVenue(r);'))throw new Error('BETA parity regression: Challenge Stats venue resolver bypasses completedResultVenue');
  const challengeSource=String(tinFoilPrepareChallenges);
  if(!String(openChallenges).includes("prepared||tinFoilPrepareChallenges(origin)"))throw new Error("Challenges must use the canonical preparation helper");
  if(!challengeSource.includes('function venueForChallenge(r){return completedResultVenue(r);}'))throw new Error('BETA parity regression: Challenges Pigeon Miles resolver bypasses completedResultVenue');
  if(!String(journeyCertificate).includes('prepared||tinFoilPrepareStatsDocument(origin,returnMode)'))throw new Error('Stats must use the canonical preparation helper');
  const certSource=String(tinFoilPrepareStatsDocument).replace(/\\s+/g,' ');
  if(!certSource.includes('function venueForResult(r){ const v=completedResultVenue(r);'))throw new Error('BETA parity regression: Stats venue resolver bypasses completedResultVenue');
  if(!certSource.includes('const pigeonStats=await tinFoilPigeonMilesForStats(crumbs,savedJourneyForStats&&savedJourneyForStats.postcode,venueForResult);'))throw new Error('BETA parity regression: Stats does not recalculate canonical Pigeon Miles');
  if(certSource.includes('bridgeMatches')||certSource.includes('cachedMiles'))throw new Error('BETA parity regression: stale Challenges mileage cache can still override Stats');


  const g=findGround(origin)||{};
  lookup=async()=>({lat:Number(g.lat),lon:Number(g.lon),postcode:'HP7 0EJ'});
  geocodeClubPostcodes=async()=>{};

  // Reproduce the live symptom: an existing Campaign has no identity, then the
  // user performs a real Find My Club search for that Campaign postcode.
  localStorage.setItem(JOURNEY_STORAGE_KEY,JSON.stringify({
    originName:origin.name,
    postcode:'HP7 0EJ',
    ended:false,
    selectedAt:'2026-09-18T20:00:00.000Z'
  }));
  document.getElementById('postcode').value='HP7 0EJ';
  document.getElementById('results').innerHTML='';
  await go(true);
  if(!TIN_FOIL_SEARCH_NUMBER_PROMISE)throw new Error('BETA identity regression: Find My Club did not start counter request');
  await TIN_FOIL_SEARCH_NUMBER_PROMISE;
  if(getCounterIncrementCalls()!==1)throw new Error('BETA identity regression: expected one counter call, got '+getCounterIncrementCalls());
  if(tinFoilCurrentSearchNumber()!==9842)throw new Error('BETA identity regression: issued counter number was not adopted');
  if(!String(document.getElementById('liveDataBadge').textContent||'').includes('#09842'))throw new Error('BETA identity regression: counter missing from live badge');

  const repaired=loadSavedJourney();
  if(Number(repaired.searchNumber)!==9842)throw new Error('BETA identity regression: existing Campaign was not backfilled with search number');
  if(repaired.callSign!=='Tango Foxtrot 2 Alpha Charlie 09842')throw new Error('BETA identity regression: Pigeon Call Sign was not backfilled');

  // Redraw after the asynchronous number arrives. The saved Campaign must show
  // the Pigeon Call Sign before we test browser refresh.
  await go(false);
  const rendered=String(document.getElementById('results').innerHTML||'');
  // Campaign UI hierarchy: larger choices first, then three primary
  // destinations above secondary housekeeping in the chosen Campaign.
  if(!html.includes('.journey-choice .journey-lozenge .round{')||
     !html.includes('.campaign-primary-nav{')||
     !html.includes('grid-template-columns:repeat(3,minmax(0,1fr))')||
     !html.includes('min-height:44px')||
     !html.includes('Choose Tin Foil FA Cup Campaign ' + String.fromCharCode(36) + '{jn}')||
     !html.includes('class="hover-label">Make This My Tin Foil FA Cup Campaign'))
    throw new Error('BETA UX: 44px Campaign choice button or desktop hover contract drifted');
  if(!rendered.includes('class="campaign-primary-nav"')||
     !rendered.includes('class="campaign-secondary-nav"'))
    throw new Error('BETA UX: chosen Campaign must separate primary navigation and secondary controls');
  const primaryNav=rendered.split('<div class="campaign-primary-nav"')[1]?.split('</div>')[0]||'';
  const secondaryNav=rendered.split('<div class="campaign-secondary-nav"')[1]?.split('</div>')[0]||'';
  if(!primaryNav.includes('My Campaign</button>')||
     !primaryNav.includes('My Stats</button>')||
     !primaryNav.includes('My Challenges</button>')||
     !primaryNav.includes('onclick="tffcMyCampaignInfo()"')||
     !html.includes('function tffcMyCampaignInfo()')||
     !html.includes('tffcScrollToFinder();')||
     !introSource.includes('This is your Tin Foil FA Cup Campaign. There are many like this, but this one is yours.')||
     !primaryNav.includes('tffcCampaignIntroduction(&quot;stats&quot;,' )||
     !primaryNav.includes('tffcCampaignIntroduction(&quot;challenges&quot;,' )||
     (primaryNav.match(/<button /g)||[]).length!==3||
     /Reset|End My Campaign|View Original Campaigns/.test(primaryNav))
    throw new Error('BETA UX: primary Campaign navigation or action wiring drifted');
  if(!secondaryNav.includes('View Original Campaigns')||
     !secondaryNav.includes('End My Campaign')||
     !secondaryNav.includes('Reset')||
     !secondaryNav.includes('Hard Reset')||
     !secondaryNav.includes('viewOriginalJourneys()')||
     !secondaryNav.includes('endMyJourney()'))
    throw new Error('BETA UX: Campaign housekeeping handlers changed');
  if(getCounterIncrementCalls()!==1)
    throw new Error('BETA UX: navigation render caused a new counter request');
  console.log('BETA 44px CAMPAIGN CHOICE + THREE-TIER NAVIGATION: PASS');
  if(!rendered.replace(/<[^>]*>/g,'').includes('Pigeon Call Sign: Tango Foxtrot 2 Alpha Charlie 09842'))throw new Error('BETA identity regression: Pigeon Call Sign did not render');
  if(!rendered.includes('placeholder="Name your pigeon"'))throw new Error('BETA identity regression: inline pigeon-name field did not render');
  if(/Save(?: My)? Pigeon/i.test(rendered))throw new Error('BETA identity regression: pigeon naming unexpectedly requires a Save control');

  // Name the Campaign pigeon using the same autosave path as blur/Enter.
  tinFoilSavePigeonName('  Percy   ');
  const named=loadSavedJourney();
  if(named.pigeonName!=='Percy')throw new Error('BETA identity regression: pigeon name did not autosave');
  const identityBackup=JSON.parse(localStorage.getItem(TIN_FOIL_CAMPAIGN_IDENTITY_BACKUP_KEY)||'null');
  if(!identityBackup||identityBackup.pigeonName!=='Percy')throw new Error('BETA identity regression: pigeon name missing from Campaign identity backup');
  await go(false);
  const namedRendered=String(document.getElementById('results').innerHTML||'');
  if(!namedRendered.includes('Pigeon Name:'))throw new Error('BETA identity regression: Pigeon Name label disappeared after autosave');
  if(!namedRendered.includes('value="Percy"'))throw new Error('BETA identity regression: saved pigeon name did not redraw inline');

  // Long-name iPhone regression: the full 19 characters survive blur, storage,
  // redraw and a browser refresh. CSS must put the input on a usable mobile row.
  tinFoilSavePigeonName('Pigeon McPigeonface');
  const longNamed=loadSavedJourney();
  if(longNamed.pigeonName!=='Pigeon McPigeonface')throw new Error('BETA mobile regression: long pigeon name was truncated in storage');
  const longBackup=JSON.parse(localStorage.getItem(TIN_FOIL_CAMPAIGN_IDENTITY_BACKUP_KEY)||'null');
  if(!longBackup||longBackup.pigeonName!=='Pigeon McPigeonface')throw new Error('BETA mobile regression: long pigeon name missing from identity backup');
  await go(false);
  const longRendered=String(document.getElementById('results').innerHTML||'');
  if(!longRendered.includes('value="Pigeon McPigeonface"'))throw new Error('BETA mobile regression: long pigeon name did not redraw completely');
  if(!longRendered.includes('class="campaign-pigeon-name"'))throw new Error('BETA mobile regression: long pigeon name lacks responsive wrapper');

  // Simulate Safari/iPad refresh: form and results disappear, in-memory current
  // identity disappears, but localStorage persists. Restore must redraw the same
  // Campaign and must not issue a second counter number.
  document.getElementById('postcode').value='';
  document.getElementById('results').innerHTML='';
  TIN_FOIL_CURRENT_SEARCH_NUMBER=null;
  const counterBeforeRefresh=getCounterIncrementCalls();
  const sequenceBeforeRefresh=TIN_FOIL_SEARCH_SEQUENCE;
  await tinFoilRestoreSavedCampaignOnLoad();
  if(getCounterIncrementCalls()!==counterBeforeRefresh)throw new Error('BETA identity regression: refresh issued a new counter number');
  if(TIN_FOIL_SEARCH_SEQUENCE!==sequenceBeforeRefresh)throw new Error('BETA identity regression: refresh changed search sequence');
  if(tinFoilCurrentSearchNumber()!==9842)throw new Error('BETA identity regression: refresh did not restore #09842');
  if(document.getElementById('postcode').value!=='HP7 0EJ')throw new Error('BETA identity regression: refresh did not restore saved postcode');
  const refreshed=String(document.getElementById('results').innerHTML||'');
  if(!refreshed.replace(/<[^>]*>/g,'').includes('Pigeon Call Sign: Tango Foxtrot 2 Alpha Charlie 09842'))throw new Error('BETA identity regression: refresh did not redraw Pigeon Call Sign');
  if(!refreshed.includes('value="Pigeon McPigeonface"'))throw new Error('BETA identity regression: refresh did not preserve full pigeon name');
  if(loadSavedJourney().pigeonName!=='Pigeon McPigeonface')throw new Error('BETA identity regression: long pigeon name changed across refresh');
  if(!refreshed.includes('Amersham Town'))throw new Error('BETA identity regression: refresh returned a blank Clubfinder');

  if(!html.includes('pigeonName:tinFoilSavedPigeonName(saved)'))throw new Error('BETA identity regression: Challenges bridge no longer carries pigeon name');

  // First opening loads only a tiny local page, not another 4.6 MB Clubfinder.
  // That page asks the existing opener to render into the new tab.
  const statsSavedBefore=JSON.stringify(loadSavedJourney());
  const statsCounterBefore=getCounterIncrementCalls();
  const competitionBeforeStats=getCompetitionFetchCalls();
  const originalPageHref=window.location.href;
  await journeyCertificate(origin);
  const openedUrls=JSON.parse(getPopupRoutes());
  const openedHistory=JSON.parse(getPopupHistory());
  if(openedUrls.length!==1||openedUrls[0]!==''||
     openedHistory.length!==1||openedHistory[0]!=='stats-beta.html')
    throw new Error('BETA Stats fast-open: did not open and label the tiny same-origin route: '+JSON.stringify({openedUrls,openedHistory}));
  const firstOpenPage=getCertificateHtml();
  // Stats' actual emitted editor script must save through the shared Campaign
  // and refresh the original Clubfinder tab; Back must sync before closing.
  const editorTagStart=firstOpenPage.indexOf('<script>(function(){var key=');
  const editorTagEnd=firstOpenPage.indexOf('</script>',editorTagStart);
  if(editorTagStart<0||editorTagEnd<0)
    throw new Error('BETA Stats: generated pigeon-name editor script not found');
  const editorJs=firstOpenPage.slice(editorTagStart+'<script>'.length,editorTagEnd);
  try{new Function(editorJs)}
  catch(e){throw new Error('BETA Stats: generated pigeon-name editor JavaScript invalid: '+e.message)}
  if(!editorJs.includes('window.opener.tinFoilRefreshCampaignIdentityDisplay()'))
    throw new Error('BETA Stats: save no longer tells original Clubfinder to redraw its identity');
  if(!firstOpenPage.includes('try{window.opener.tinFoilRefreshCampaignIdentityDisplay();}catch(e){}try{window.opener.tffcScrollToFinder();}'))
    throw new Error('BETA Stats: Back no longer synchronises the Clubfinder name before focus');
  if(!firstOpenPage.includes('YOUR TIN FOIL FA CUP CAMPAIGN')||
     firstOpenPage.includes('Preparing Your Stats…'))
    throw new Error('BETA Stats fast-open: prepared tab did not finish with the campaign certificate');
  if(!await tinFoilRenderStatsFromOpener(window.open('')))
    throw new Error('BETA Stats fast-open: ready Clubfinder did not render the pop-up');
  const instantPage=getCertificateHtml();
  function checkStatsImages(page){
    const urls=[...page.matchAll(new RegExp('<img[^>]+src="(assets/stats-report/[a-z0-9-]+[.](?:png|webp))"','g'))].map(m=>m[1]);
    if(urls.length!==7||new Set(urls).size!==7||page.includes('data:image/png;base64,'))
      throw new Error('BETA Stats: expected seven distinct external report images; got '+JSON.stringify(urls));
    return urls;
  }
  const statsImages=checkStatsImages(instantPage);
  if(instantPage.length<10000||!instantPage.includes('Pigeon McPigeonface')||
     !instantPage.includes('Tango Foxtrot 2 Alpha Charlie 09842')||
     !instantPage.includes('Thame United')||
     !instantPage.includes('<meta name="viewport" content="width=980">'))
    throw new Error('BETA Stats fast-open: original report, identity or wide viewport lost');
  if(getCompetitionFetchCalls()!==competitionBeforeStats)
    throw new Error('BETA Stats fast-open: opening triggered a redundant competition fetch');
  if(window.location.href!==originalPageHref)
    throw new Error('BETA Stats fast-open: opening navigated away from Clubfinder');
  // Genuine refresh retains the existing canonical route and fetches fresh data.
  const originalSearch=window.location.search;
  window.location.search='?stats=1';
  await tinFoilMaybeOpenCanonicalStatsRoute();
  const statsPage=getCertificateHtml();
  if(JSON.stringify(checkStatsImages(statsPage))!==JSON.stringify(statsImages))
    throw new Error('BETA Stats refresh: report image paths changed');
  if(!statsPage.includes('<meta name="viewport" content="width=980">')||
     !statsPage.includes('grid-template-columns:repeat(6,minmax(0,1fr))')||
     !statsPage.includes('Pigeon McPigeonface')||
     !statsPage.includes('Tango Foxtrot 2 Alpha Charlie 09842')||
     !statsPage.includes('Thame United'))
    throw new Error('BETA Stats refresh: original zoomable report or campaign missing');
  document.open();
  await tinFoilMaybeOpenCanonicalStatsRoute();
  const refreshedStats=getCertificateHtml();
  if(!refreshedStats.includes('<meta name="viewport" content="width=980">')||
     !refreshedStats.includes('Pigeon McPigeonface')||
     !refreshedStats.includes('Tango Foxtrot 2 Alpha Charlie 09842')||
     !refreshedStats.includes('Thame United'))
    throw new Error('BETA Stats refresh: blank page or stale campaign');
  window.location.search=originalSearch;
  if(getCounterIncrementCalls()!==statsCounterBefore||
     JSON.stringify(loadSavedJourney())!==statsSavedBefore)
    throw new Error('BETA Stats: navigation altered campaign or allocated a call sign');
  console.log('BETA STATS LIGHT FIRST OPEN + CANONICAL REFRESH: PASS');

  // Execute the exact editor script rendered into Stats. A name entered there
  // must persist to the shared Campaign AND notify the still-open Clubfinder.
  const statsHandlers={};
  let identityRefreshCalls=0;
  const fakeStatsDocument={addEventListener(name,listener){statsHandlers[name]=listener;}};
  const fakeStatsWindow={opener:{closed:false,tinFoilRefreshCampaignIdentityDisplay(){identityRefreshCalls++;}}};
  new Function('window','document','localStorage',editorJs)(fakeStatsWindow,fakeStatsDocument,localStorage);
  if(typeof statsHandlers.change!=='function')
    throw new Error('BETA Stats editor: real generated change handler was not installed');
  const nameBeforeStatsEdit=loadSavedJourney().pigeonName;
  statsHandlers.change({target:{
    matches(selector){return selector==='.stats-pigeon-editor';},
    dataset:{campaignCallSign:tinFoilSavedCallSign(loadSavedJourney())},
    value:'Stats Named Me'
  }});
  if(loadSavedJourney().pigeonName!=='Stats Named Me'||identityRefreshCalls!==1)
    throw new Error('BETA Stats editor: name was not persisted and synchronised immediately with opener');
  if(getCounterIncrementCalls()!==statsCounterBefore)
    throw new Error('BETA Stats editor: name edit incremented the counter');
  tinFoilSavePigeonName(nameBeforeStatsEdit);
  if(JSON.stringify(loadSavedJourney())!==statsSavedBefore)
    throw new Error('BETA Stats editor: test restoration unexpectedly changed saved Campaign identity');
  console.log('BETA STATS NAME EDIT -> ORIGINAL CLUBFINDER: PASS');

  // Execute the real Clubfinder -> Challenges producer path, not merely a
  // static source check. It must export canonical miles and the full identity
  // while retaining the exact rendered Campaign for Exit/Back navigation.
  // Exercise the new, page-local Stage C bridge builder directly with a fixed
  // timestamp and a synthetic custodian. It must only assemble the v1 record:
  // NO storage writes, counter allocation, mutation or navigation.
  const builderSaved=loadSavedJourney();
  const builderProgress={awayTies:1,pigeonMiles:314.125,campaignRound:4};
  const builderSnapshot={pigeonMiles:314,source:'VM fixture'};
  const builderInputs=JSON.stringify([builderSaved,builderProgress,builderSnapshot]);
  const builderLocal=getLocalStoreSnapshot(),builderSession=getSessionStoreSnapshot();
  const builderCounter=getCounterIncrementCalls(),builderHref=window.location.href;
  const record=tinFoilBuildChallengeBridgeRecord(
    origin,{carrier:{name:'Crowborough Athletic FC'}},[{},{}],
    builderSaved,builderProgress,builderSnapshot,'2026-09-25T16:05:00.000Z'
  );
  if(record.source!=='Clubfinder v7.6'||
     record.originName!==origin.name||
     record.currentCustodian!=='Crowborough Athletic FC'||
     record.postcode!=='HP7 0EJ'||
     record.selectedAt!==builderSaved.selectedAt||
     record.searchNumber!==9842||
     record.callSign!=='Tango Foxtrot 2 Alpha Charlie 09842'||
     record.pigeonName!=='Pigeon McPigeonface'||
     record.tiesPlayed!==2||
     record.awayTies!==1||
     record.pigeonMiles!==314.125||
     record.campaignRound!==4||
     record.ended!==false||
     record.statsSnapshot!==builderSnapshot||
     record.updatedAt!=='2026-09-25T16:05:00.000Z')
    throw new Error('Stage C: pure builder changed the v1 bridge shape: '+JSON.stringify(record));
  if(JSON.stringify([builderSaved,builderProgress,builderSnapshot])!==builderInputs||
     getLocalStoreSnapshot()!==builderLocal||
     getSessionStoreSnapshot()!==builderSession||
     getCounterIncrementCalls()!==builderCounter||
     window.location.href!==builderHref)
    throw new Error('Stage C: bridge record assembly mutated inputs or caused I/O');
  const noCampaign=tinFoilBuildChallengeBridgeRecord(
    origin,{carrier:null},[],null,
    {awayTies:0,pigeonMiles:0,campaignRound:0},{pigeonMiles:0},
    '2026-09-25T16:06:00.000Z'
  );
  if(noCampaign.originName!==origin.name||
     noCampaign.currentCustodian!==origin.name||
     noCampaign.postcode!==''||
     noCampaign.selectedAt!==null||
     noCampaign.searchNumber!==null||
     noCampaign.callSign!==''||
     noCampaign.pigeonName!==''||
     noCampaign.tiesPlayed!==0||
     noCampaign.ended!==false)
    throw new Error('Stage C: absent optional saved data did not preserve defaults');

  const priorCounterCalls=getCounterIncrementCalls();
  const priorSavedCampaign=JSON.stringify(loadSavedJourney());
  await openChallenges(origin);
  const bridged=JSON.parse(localStorage.getItem(TIN_FOIL_CHALLENGE_BRIDGE_KEY)||'null');
  if(!bridged||bridged.source!=='Clubfinder v7.6')throw new Error('BETA bridge contract: actual openChallenges did not create a Clubfinder bridge');
  if(bridged.originName!==origin.name)throw new Error('BETA bridge contract: campaign origin changed');
  if(bridged.selectedAt!==loadSavedJourney().selectedAt)throw new Error('BETA bridge contract: selectedAt changed');
  if(bridged.callSign!=='Tango Foxtrot 2 Alpha Charlie 09842')throw new Error('BETA bridge contract: Call Sign missing from bridge');
  if(bridged.pigeonName!=='Pigeon McPigeonface')throw new Error('BETA bridge contract: full Pigeon Name missing');
  if(!Number.isFinite(bridged.pigeonMiles)||bridged.pigeonMiles<=0)throw new Error('BETA bridge contract: verified mileage missing');
  if(bridged.tiesPlayed!==(buildJourney(origin).breadcrumbs||[]).length)throw new Error('BETA bridge contract: verified ties count mismatch');
  if(!bridged.statsSnapshot||bridged.statsSnapshot.pigeonMiles!==Math.round(bridged.pigeonMiles))throw new Error('BETA bridge contract: cached stats differ from verified miles');

  // Stage C baseline: lock the ACTUAL producer's v1 payload before extracting
  // its record assembly. This is intentionally validated against the original
  // source first; venue selection, replay progression and counters remain live.
  const bridgeFields=[
    'source','originName','currentCustodian','postcode','selectedAt',
    'searchNumber','callSign','pigeonName','tiesPlayed','awayTies',
    'pigeonMiles','campaignRound','ended','statsSnapshot','updatedAt'
  ];
  const actualFields=Object.keys(bridged).sort().join('|');
  if(actualFields!==bridgeFields.sort().join('|')){
    throw new Error('Stage C: v1 bridge schema unexpectedly changed: '+actualFields);
  }
  if(bridged.currentCustodian!==(buildJourney(origin).carrier||origin).name)
    throw new Error('Stage C: current custodian missing from producer');
  if(bridged.postcode!=='HP7 0EJ'||bridged.searchNumber!==9842)
    throw new Error('Stage C: origin postcode or stable call-sign number changed');
  if(bridged.ended!==false)
    throw new Error('Stage C: active Campaign incorrectly exported as ended');
  if(!Number.isInteger(bridged.awayTies)||bridged.awayTies<0||
     bridged.awayTies>bridged.tiesPlayed)
    throw new Error('Stage C: away-tie progression left legal range');
  if(!Number.isInteger(bridged.campaignRound)||bridged.campaignRound<0||
     bridged.campaignRound>13)
    throw new Error('Stage C: qualifying round index changed');
  if(Math.abs(bridged.pigeonMiles-pigeon.miles)>1e-8)
    throw new Error('Stage C: bridge mileage differs from resolved ground-by-ground mileage');
  if(bridged.statsSnapshot.origin!==origin.name||
     bridged.statsSnapshot.currentCustodian!==bridged.currentCustodian||
     bridged.statsSnapshot.searchNumber!==bridged.searchNumber||
     bridged.statsSnapshot.callSign!==bridged.callSign)
    throw new Error('Stage C: derived Stats snapshot no longer belongs to the campaign');
  if(!Number.isFinite(Date.parse(bridged.updatedAt))||
     new Date(bridged.updatedAt).toISOString()!==bridged.updatedAt)
    throw new Error('Stage C: bridge update timestamp is not ISO');

  if(sessionStorage.getItem('tffc.challengeOrigin')!=='clubfinder-beta')throw new Error('BETA bridge contract: origin marker was not saved');
  if(window.location.href!=='challenges-beta.html')throw new Error('BETA bridge contract: direct Deck route missing');
  // Browser Back must have a real Clubfinder entry to return to.
  // The launch itself uses href; the VM stub observes its destination.
  if(typeof window.location.replace!=='function')
    throw new Error('BETA navigation: location stub must model browser navigation');
  const returnRecord=JSON.parse(sessionStorage.getItem(TIN_FOIL_CLUBFINDER_RETURN_SNAPSHOT_KEY)||'null');
  if(!returnRecord||returnRecord.postcode!=='HP7 0EJ'||!returnRecord.resultsHtml.includes('Pigeon McPigeonface'))throw new Error('BETA bridge contract: full Campaign return snapshot missing');
  if(getCounterIncrementCalls()!==priorCounterCalls)throw new Error('BETA bridge contract: opening Challenges issued a counter number');
  if(JSON.stringify(loadSavedJourney())!==priorSavedCampaign)throw new Error('BETA bridge contract: leaving Clubfinder rewrote the saved Campaign');

  // Simulate navigation back to Clubfinder after the Deck has opened.
  document.getElementById('results').innerHTML='';
  document.getElementById('postcode').value='';
  if(!tinFoilRestoreClubfinderReturnSnapshot())throw new Error('BETA return contract: Campaign snapshot was not restored');
  if(document.getElementById('postcode').value!=='HP7 0EJ')throw new Error('BETA return contract: campaign postcode lost');
  if(!document.getElementById('results').innerHTML.includes('Pigeon McPigeonface'))throw new Error('BETA return contract: pigeon identity lost');
  if(getCounterIncrementCalls()!==priorCounterCalls)throw new Error('BETA return contract: snapshot restoration issued a counter number');
  if(JSON.stringify(loadSavedJourney())!==priorSavedCampaign)throw new Error('BETA return contract: snapshot restoration rewrote saved Campaign');
  console.log('BETA CLUBFINDER -> CHALLENGES -> CLUBFINDER SNAPSHOT: PASS');


  console.log('BETA HISTORICAL VENUE -> PIGEON MILES -> FLOWN PARITY: PASS');
  console.log('BETA Petts Wood venue: The New Inn Stadium, BR2 8HQ — PASS');
  console.log('BETA Amersham Pigeon Miles:',pigeon.display);
  console.log('BETA COUNTER -> PIGEON NAME -> LONG-NAME REFRESH PERSISTENCE: PASS');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
`;

try{
  vm.runInContext(scripts+'\n'+assertions,sandbox,{filename:'beta/clubfinder-beta.html'});
}catch(e){
  console.error(e.stack||e);
  process.exit(1);
}

(async()=>{
  const script=liteScript, storage={}, redirects=[];
  let renders=0;
  const origin='https://anvilspringstien.github.io';
  const source={
    closed:false,location:{origin},
    async tinFoilRenderStatsFromOpener(){renders++;return true}
  };
  const page={
    opener:source,
    location:{origin,replace:url=>redirects.push(String(url))}
  };
  const session={
    getItem:k=>storage[k]??null,
    setItem:(k,v)=>{storage[k]=String(v)},
    removeItem:k=>{delete storage[k]}
  };
  const ctx={window:page,sessionStorage:session,console,setTimeout,clearTimeout,requestAnimationFrame:fn=>fn()};
  await vm.runInNewContext(script,{...ctx,requestAnimationFrame:()=>{}},{filename:'beta/stats-beta.html'});
  if(renders!==1||redirects.length||storage['tffc.stats-fast-open.v1']!=='1')
    throw new Error('BETA lite Stats: first load failed to use available opener');
  await vm.runInNewContext(script,ctx,{filename:'beta/stats-beta.html'});
  if(renders!==1||redirects.length!==1||redirects[0]!=='clubfinder-beta.html?stats=1')
    throw new Error('BETA lite Stats: browser refresh did not fetch canonical fresh route');
  page.opener=null;
  redirects.length=0;
  await vm.runInNewContext(script,ctx,{filename:'beta/stats-beta.html'});
  if(redirects.length!==1||redirects[0]!=='clubfinder-beta.html?stats=1')
    throw new Error('BETA lite Stats: missing opener failed to use canonical fallback');
  // Safari privacy controls can suppress opener access; a foreign-origin tab
  // must not be allowed to render our campaign. Both cases fall back safely.
  delete storage['tffc.stats-fast-open.v1'];
  page.opener={closed:false,location:{origin:'https://other.example'},
    async tinFoilRenderStatsFromOpener(){renders++;return true}};
  redirects.length=0;
  await vm.runInNewContext(script,ctx,{filename:'beta/stats-beta.html'});
  if(renders!==1||redirects.length!==1||redirects[0]!=='clubfinder-beta.html?stats=1')
    throw new Error('BETA lite Stats: cross-origin opener did not fall back without rendering');
  delete storage['tffc.stats-fast-open.v1'];
  page.opener={closed:false,location:{origin},
    async tinFoilRenderStatsFromOpener(){throw new Error('simulated opener failure')}};
  redirects.length=0;
  await vm.runInNewContext(script,ctx,{filename:'beta/stats-beta.html'});
  if(renders!==1||redirects.length!==1||redirects[0]!=='clubfinder-beta.html?stats=1')
    throw new Error('BETA lite Stats: broken opener failed to recover via canonical route');
  console.log('BETA STATS LIGHT ROUTE: first open, refresh, missing/cross-origin/broken opener — PASS');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
