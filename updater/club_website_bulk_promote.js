#!/usr/bin/env node
'use strict';
// Reviewed evidence -> reproducible website map. Competition/search eligibility is read-only.
const fs=require('node:fs'),path=require('node:path');
const securityHold='owner_observed_security_warning';
const blockingWithdrawalStatuses=new Set([securityHold,'owner_confirmed_unsuitable_destination']);
const withdrawalStatuses=new Set(['club_confirmed_offline',...blockingWithdrawalStatuses]);
function literalRange(html,name,open,close){
 const tag='const '+name+'=',at=html.indexOf(tag);if(at<0)throw Error('Missing '+name);
 const begin=at+tag.length;let depth=0,quoted=false,escaped=false;
 if(html[begin]!==open)throw Error('Unexpected '+name);
 for(let i=begin;i<html.length;i++){const c=html[i];if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue}
 if(c==='"'){quoted=true;continue}if(c===open)depth++;else if(c===close&&!--depth)return {begin,end:i+1,value:JSON.parse(html.slice(begin,i+1))}}
 throw Error('Unclosed '+name);
}
const normal=s=>String(s).toLowerCase().replace(/&/g,' and ').replace(/\b(fc|cfc)\b/g,' ').replace(/\bafc\s*$/g,' ').replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();
function registry(eligible,competition){
 const names=new Set(eligible.map(c=>c.name));
 function visit(value){if(!value||typeof value!=='object')return;
  if(typeof value.home==='string'&&typeof value.away==='string')for(const club of [value.home,value.away])if(club.trim()&&!/\s\/\s|\b(?:winner|loser|tbc|tbd)\b/i.test(club))names.add(club);
  for(const child of Object.values(value))if(child&&typeof child==='object')visit(child);
 }
 visit(competition);return names;
}
function promote(html,competition,ledger){
 const eligible=literalRange(html,'ELIGIBLE','[',']').value,existing=literalRange(html,'CLUB_WEBSITES','{','}').value;
 if(new Set(eligible.map(c=>c.name)).size!==eligible.length)throw Error('Duplicate eligible club identities');
 const names=registry(eligible,competition),approved={...existing},seen=new Set(),accepted=[],replaced=[],removed=[],errors=[];
 if(ledger.schema_version!==1||!Array.isArray(ledger.verified))throw Error('Expected schema_version=1 and verified array');
 const withdrawn=ledger.withdrawn??[];
 if(!Array.isArray(withdrawn))throw Error('Expected withdrawn array');
 const reviews=[...ledger.verified.map(item=>[item,false]),...withdrawn.map(item=>[item,true])];
 for(const [item,remove] of reviews){
  const {club,url,evidence_url,status,replaces_url}=item,verified_on=item.verified_on||ledger.verified_on;
  if(!Array.isArray(item.aliases||[])){errors.push('Invalid aliases: '+club);continue}
  const identities=[club,...(item.aliases||[])];
  if(identities.some(n=>typeof n!=='string'||!names.has(n))){errors.push('Unknown competition club: '+club);continue}
  if(identities.some(n=>normal(n)!==normal(club))){errors.push('Alias identity mismatch: '+club);continue}
  if(identities.some(n=>seen.has(n))||new Set(identities).size!==identities.length){errors.push('Duplicate approval: '+club);continue}
  identities.forEach(n=>seen.add(n));
  const validStatus=remove?withdrawalStatuses.has(status):status==='verified_official_club_site';
  if(!validStatus||(remove&&(typeof item.reason!=='string'||!item.reason.trim()))){errors.push('Not independently verified: '+club);continue}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(verified_on||'')||!evidence_url){errors.push('Missing evidence/date: '+club);continue}
  try{const u=new URL(url),e=new URL(evidence_url);
   if(u.protocol!=='https:'||e.protocol!=='https:'||u.username||u.password||e.username||e.password)throw Error('HTTPS required');
   if(/(^|\.)(facebook\.com|instagram\.com|twitter\.com|x\.com|wikipedia\.org)$/i.test(u.hostname))throw Error('Social/directory URL');
  }catch(err){errors.push('Invalid URL for '+club+': '+err.message);continue}
  if(replaces_url!==undefined){
   try{
    const prior=new URL(replaces_url);
    if(remove||prior.protocol!=='https:'||prior.username||prior.password||replaces_url===url||
       typeof item.reason!=='string'||!item.reason.trim()||existing[club]===undefined)throw Error();
   }catch{errors.push('Invalid reviewed replacement: '+club);continue}
  }
  if(identities.some(n=>existing[n]&&existing[n]!==url&&existing[n]!==replaces_url)){errors.push('Existing mapping conflict: '+club);continue}
  for(const name of identities){
   if(remove){
    if(Object.hasOwn(existing,name)){delete approved[name];removed.push(name)}
   }else if(!existing[name]){approved[name]=url;accepted.push(name)}
   else if(existing[name]!==url){approved[name]=url;replaced.push(name)}
  }
 }
 if(errors.length)throw Error(errors.join('\n'));
 return {schema_version:1,eligible:eligible.length,known_competition_identities:names.size,accepted,replaced,removed,website_count:Object.keys(approved).length,websites:Object.fromEntries(Object.entries(approved).sort(([a],[b])=>a.localeCompare(b,'en-GB')))};
}
function applyMapping(html,websites){const r=literalRange(html,'CLUB_WEBSITES','{','}');return html.slice(0,r.begin)+JSON.stringify(websites)+html.slice(r.end)}
function main(){
 const args=process.argv.slice(2),option=k=>{const i=args.indexOf(k);return i<0?null:args[i+1]},ledgerFile=option('--ledger'),output=option('--out');
 if(!ledgerFile||!output)throw Error('Usage: node updater/club_website_bulk_promote.js --ledger reviewed.json --out mapping.json [--apply-beta] [--apply-public]');
 const root=path.join(__dirname,'..'),beta=path.join(root,'beta/clubfinder-beta.html'),publicFile=path.join(root,'clubfinder.html'),canonical=path.join(root,'competition.json');
 if([beta,canonical,publicFile,path.resolve(ledgerFile)].includes(path.resolve(output)))throw Error('Output cannot replace an application, competition or evidence input');
 const competition=JSON.parse(fs.readFileSync(canonical,'utf8')),ledger=JSON.parse(fs.readFileSync(ledgerFile,'utf8'));
 const holds=new Set(),retired=new Map();
 for(const file of fs.readdirSync(__dirname).filter(name=>/^club_website_verified_batch_.*\.json$/.test(name))){
  const evidence=JSON.parse(fs.readFileSync(path.join(__dirname,file),'utf8'));
  for(const row of evidence.verified||[]){
   if(row.status==='verified_official_club_site'&&row.replaces_url){
    const name=normal(row.club),hosts=retired.get(name)||new Set();
    hosts.add(new URL(row.replaces_url).hostname.replace(/^www\./,''));
    retired.set(name,hosts);
   }
  }
  for(const row of evidence.withdrawn||[]){
   if(blockingWithdrawalStatuses.has(row.status)) for(const name of [row.club,...(row.aliases||[])]) holds.add(name);
  }
 }
 for(const row of ledger.verified||[]){
  if([row.club,...(row.aliases||[])].some(name=>holds.has(name)))throw Error('Active website warning requires separate restoration approval: '+row.club);
  const hosts=retired.get(normal(row.club));
  if(hosts?.has(new URL(row.url).hostname.replace(/^www\./,'')))throw Error('Retired website requires separate restoration approval: '+row.club);
 }
 const html=fs.readFileSync(beta,'utf8'),result=promote(html,competition,ledger);
 const publicHtml=args.includes('--apply-public')?fs.readFileSync(publicFile,'utf8'):null;
 const publicResult=publicHtml===null?null:promote(publicHtml,competition,ledger);
 fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
 if(args.includes('--apply-beta'))fs.writeFileSync(beta,applyMapping(html,result.websites));
 if(publicResult)fs.writeFileSync(publicFile,applyMapping(publicHtml,publicResult.websites));
 console.log(JSON.stringify({eligible:result.eligible,known_competition_identities:result.known_competition_identities,accepted:result.accepted.length,replaced:result.replaced.length,removed:result.removed.length,website_count:result.website_count,beta_applied:args.includes('--apply-beta'),public_accepted:publicResult?.accepted.length??null,public_replaced:publicResult?.replaced.length??null,public_removed:publicResult?.removed.length??null,public_applied:publicResult!==null},null,2));
}
module.exports={literalRange,normal,registry,promote,applyMapping,withdrawalStatuses};
if(require.main===module){try{main()}catch(error){console.error(error.message);process.exitCode=1}}
