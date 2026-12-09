import {campaignView} from '../beta/barry-air/campaign-adapter.mjs';

const feed = 'https://tinfoilfacup.com/competition.json';
const refreshMs = 60000;

// One bounded fetch per active room per minute. The stored participant origin
// is the lookup key. The browser never supplies a fixture or feed revision.
export function campaignResolver(fetcher = fetch, clock = Date.now) {
 let current, pending, checked = -Infinity, failed = false;
 return async originName => {
  if(clock() - checked >= refreshMs && !pending) {
   pending = (async () => {
    const response = await fetcher(feed, {cache:'no-store', signal:AbortSignal.timeout(5000)});
    if(!response.ok)throw Error('Competition feed unavailable');
    const data = await response.json();
    const revision = Date.parse(data?.updated_at);
    if(!Number.isFinite(revision)||!data.season||!data.source_round||!data.results||!data.result_history||!Object.keys(data.fixtures||{}).length)
     throw Error('Invalid competition feed');
    if(!current||revision>current.revision)
     current={revision,view:campaignView(data),entries:new Map()};
    failed=false;
   })().catch(error=>{failed=true;throw error;}).finally(()=>{checked=clock();pending=undefined;});
  }
  await pending;
  if(failed)throw Error('Competition feed unavailable');
  const {revision,view,entries}=current;
  if(entries.has(originName))return entries.get(originName);
  const origin=view.origins.find(club=>club.name===originName);
  if(!origin)return null;
  const {carrier}=view.buildJourney(origin);
  const state=view.competitionState(carrier);
  const next=state.type==='replay'&&state.replay
   ?view.resolveLiveFixtureForCarrier(state.replay,carrier,true)
   :view.nextRoundInfo(carrier,true)?.knownFixture;
  const metadata={revision,custodian:carrier.name,fixture:next?.home&&next?.away
   ?next.home+' v '+next.away:'Fixture to be announced'};
  entries.set(originName,metadata);
  return metadata;
 };
}
