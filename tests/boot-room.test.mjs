import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {RoomStore,RoomError,digest,token,DAY} from '../boot-room-worker/store.mjs';
function fixture(start=Date.now()){const db=new DatabaseSync(':memory:');const storage={sql:{exec(query,...args){const statement=db.prepare(query);return {toArray:()=>statement.all(...args)};}},transactionSync(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};storage.sql.exec=(query,...args)=>{const statement=db.prepare(query);if(statement.columns().length)return {toArray:()=>statement.all(...args)};statement.run(...args);return {toArray:()=>[]};};let time=start;const clock=()=>time;return {storage,room:new RoomStore(storage,clock),advance:n=>time+=n,now:clock};}
function join(f,name='Checky',i='invite',s='session'){f.room.invite(name,i);f.room.redeem(i,s);return s;}
function open(f){f.room.admin({type:'doors',open:true,until:f.now()+3600000,next:'Next matchday'});}
test('closed by default, invitations are single-use and credentials are hashed',async()=>{const f=fixture();const raw=token(),hash=await digest(raw);assert.equal(raw.length,64);assert.notEqual(hash,raw);f.room.invite('Checky',hash);assert.throws(()=>f.room.redeem(raw,'session'),RoomError);f.room.redeem(hash,'session');assert.throws(()=>f.room.redeem(hash,'other'));assert.equal(f.room.snapshot('session').open,false);assert.throws(()=>f.room.action('session',{type:'message',text:'hello'}),/closed/);});
test('two identities see persistent messages/replies/hearts; content is attributed by server',()=>{const f=fixture();const a=join(f),b=join(f,'Bert','invite2','session2');open(f);const m=f.room.action(a,{type:'message',text:'A pie please',name:'Fake Barry'});f.room.action(b,{type:'message',text:'Make that two',replyTo:m.id});f.room.action(b,{type:'heart',id:m.id,liked:true});f.room.action(b,{type:'heart',id:m.id,liked:true});const restarted=new RoomStore(f.storage,f.now);const d=restarted.snapshot(a);assert.equal(d.messages.length,2);assert.equal(d.messages[0].name,'Checky');assert.equal(d.messages[0].hearts,1);assert.equal(d.messages[1].replyTo,m.id);assert.equal(restarted.snapshot(b).messages[0].hearted,true);});
test('closing and closing deadline reject writes including hearts; history remains readable',()=>{const f=fixture();const a=join(f);open(f);const m=f.room.action(a,{type:'message',text:'Hello'});f.advance(3600001);assert.throws(()=>f.room.action(a,{type:'message',text:'Too late'}),/closed/);assert.equal(f.room.snapshot(a).messages.length,1);open(f);f.room.admin({type:'doors',open:false,next:'Tomorrow'});assert.throws(()=>f.room.action(a,{type:'heart',id:m.id,liked:true}),/closed/);});
test('report, remove, suspend: existing credentials cannot post or read afterwards',()=>{const f=fixture();const a=join(f),b=join(f,'Bert','i2','s2');open(f);const m=f.room.action(a,{type:'message',text:'bad text'});f.room.action(b,{type:'report',id:m.id});let admin=f.room.admin({type:'status'});assert.equal(admin.reports.length,1);f.room.admin({type:'delete',id:m.id});assert.equal(f.room.snapshot(b).messages[0].text,'Message removed by a moderator');assert.throws(()=>f.room.action(b,{type:'message',text:'reply',replyTo:m.id}),/no longer/);f.room.admin({type:'suspend',id:admin.people[0].id});assert.throws(()=>f.room.snapshot(a),/expired/);assert.throws(()=>f.room.action(a,{type:'message',text:'bypass'}),/expired/);assert.equal(f.room.snapshot(b).messages.length,1);});
test('bounded messages, text, rates, membership and retention',()=>{const f=fixture();const a=join(f);open(f);assert.throws(()=>f.room.action(a,{type:'message',text:'x'.repeat(501)}));for(let i=0;i<5;i++)f.room.action(a,{type:'message',text:'Hi'});assert.throws(()=>f.room.action(a,{type:'message',text:'Sixth'}),e=>e.status===429);f.advance(10001);f.room.action(a,{type:'message',text:'Allowed'});for(let i=1;i<10;i++)f.room.invite('Pigeon '+i,'i'+i);assert.throws(()=>f.room.invite('Eleventh','i11'),/Ten/);f.advance(7*DAY+1);const d=f.room.admin({type:'status'});assert.equal(d.messages.length,0);assert.equal(d.people.length,0);});
test('room retains at most 200 messages, global daily actions and joins are bounded',()=>{const f=fixture();const a=join(f);open(f);for(let i=0;i<201;i++){f.advance(10001);f.room.action(a,{type:'message',text:String(i)});}assert.equal(f.room.snapshot(a).messages.length,200);for(let i=0;i<200;i++)f.room.join(a);assert.throws(()=>f.room.join(a),e=>e.status===429);});

test('room daily action cap persists and resets the following day; logout revokes identity',()=>{const f=fixture(Date.UTC(2026,10,6));const a=join(f);f.room.admin({type:'doors',open:true,until:f.now()+12*3600000,next:'Tomorrow'});for(let i=0;i<2000;i++){f.advance(10001);f.room.action(a,{type:'message',text:'Message'});}assert.throws(()=>f.room.action(a,{type:'message',text:'Over allowance'}),e=>e.status===429);f.advance(DAY);open(f);f.room.action(a,{type:'message',text:'New day'});assert.equal(f.room.admin({type:'status'}).usage.actions,1);f.room.logout(a);assert.throws(()=>f.room.snapshot(a),e=>e.status===401);});

test('report receipts survive reconnect and are private to the reporting participant',()=>{const f=fixture();const a=join(f),b=join(f,'Bert','i2','s2');open(f);const m=f.room.action(a,{type:'message',text:'A test message'});f.room.admin({type:'doors',open:false,next:'Tomorrow'});const receipt=f.room.action(b,{type:'report',id:m.id});assert.equal(receipt.id,m.id);assert.equal(f.room.snapshot(b).messages[0].reported,true);assert.equal(f.room.snapshot(a).messages[0].reported,false);const reloaded=new RoomStore(f.storage,f.now);assert.equal(reloaded.snapshot(b).messages[0].reported,true);assert.equal(reloaded.admin({type:'status'}).reports.length,1);});
test('public door details expose no people, credentials, messages, reports or usage and respect expiry',()=>{
 const f=fixture();const a=join(f);open(f);const m=f.room.action(a,{type:'message',text:'Private conversation'});f.room.action(a,{type:'report',id:m.id});
 const doors=f.room.doors();assert.deepEqual(Object.keys(doors).sort(),['next','open','until']);assert.equal(doors.open,true);
 f.advance(3600001);assert.equal(f.room.doors().open,false);assert.equal(f.room.snapshot(a).messages.length,1);
});

// The advertised 09:00–23:45 day must fit one bounded room opening.
test('a full matchday closes exactly at the deadline and openings beyond sixteen hours are rejected',()=>{
 const f=fixture(),a=join(f),duration=(14*60+45)*60000;
 f.room.admin({type:'doors',open:true,until:f.now()+duration,next:'Monday draw'});
 f.advance(duration-1);assert.equal(f.room.doors().open,true);
 f.advance(1);assert.equal(f.room.doors().open,false);
 assert.throws(()=>f.room.action(a,{type:'message',text:'Too late'}),/closed/);
 assert.throws(()=>f.room.admin({type:'doors',open:true,until:f.now()+16*3600000+1,next:'Later'}),/16 hours/);
});

test('Campaign enrollment matches the invitation, and only an admin assigns the badge',()=>{
 const f=fixture();
 const campaign={callSign:'TF2AC 01001',name:'Test Pigeon',custodian:'Example Town',fixture:'Example Town v Example United'};
 f.room.invite(campaign.name,'campaign-invite',campaign.callSign,true);
 assert.throws(()=>f.room.redeem('campaign-invite','wrong',{...campaign,callSign:'TF2AC 01002'}),e=>e.status===403);
 assert.throws(()=>f.room.redeem('campaign-invite','wrong'),e=>e.status===403);
 f.room.redeem('campaign-invite','campaign-session',campaign);
 const member=join(f,'Other Pigeon','ordinary-invite','ordinary-session');
 open(f);
 f.room.action('campaign-session',{type:'message',text:'Campaign check'});
 f.room.action(member,{type:'message',text:'Ordinary check',moderator:true,campaign});
 const [first,second]=f.room.snapshot(member).messages;
 assert.equal(first.campaign.callSign,campaign.callSign);
 assert.equal(first.campaign.fixture,campaign.fixture);
 assert.equal(first.moderator,true);
 assert.equal(second.moderator,undefined);
 assert.equal(second.campaign,undefined);
});

test('walk-in needs an enabled opening, remembers the Campaign and prevents suspended rejoining',()=>{
 const f=fixture();
 const claim={name:'Lab Pigeon',callSign:'TF2AC 01001',custodian:'Example Town',fixture:'Example Town v Example United',moderator:true};
 const walkIn=()=>f.room.walkIn(claim,'session');
 assert.throws(walkIn,e=>e.status===403);
 open(f);
 assert.throws(walkIn,e=>e.status===403);
 f.room.admin({type:'doors',open:true,walkIn:true,until:f.now()+3600000,next:'Next opening to be announced'});
 assert.equal(f.room.doors().walkIn,true);
 const guest=walkIn();
 const saved=f.room.snapshot('session').you;
 assert.equal(saved.campaign.callSign,claim.callSign);
 assert.equal(saved.moderator,false);
 assert.throws(walkIn,e=>e.status===409);
 f.room.action('session',{type:'message',text:'Lab reporting in'});
 f.room.admin({type:'suspend',id:guest.id});
 assert.throws(()=>f.room.snapshot('session'),e=>e.status===401);
 assert.throws(walkIn,e=>e.status===403);
 f.room.admin({type:'doors',open:false,next:'Check back for the next opening'});
 assert.equal(f.room.doors().walkIn,undefined);
});

test('reinstating a walk-in keeps the old session revoked and allows a fresh join',()=>{
 const f=fixture();
 const claim={name:'Test Pigeon',callSign:'TF2AC 01001',custodian:'Example Town',fixture:'Example Town v Example United'};
 f.room.admin({type:'doors',open:true,walkIn:true,until:f.now()+3600000,next:'Tomorrow'});
 const {id}=f.room.walkIn(claim,'old');
 f.room.admin({type:'suspend',id});
 const status=f.room.admin({type:'reinstate',id});
 assert.equal(status.people[0].callSign,claim.callSign);
 assert.throws(()=>f.room.snapshot('old'),e=>e.status===401);
 assert.equal(f.room.walkIn(claim,'fresh').id,id);
 assert.equal(f.room.snapshot('fresh').you.campaign.callSign,claim.callSign);
});

test('undo is private to the reporting pigeon and dismiss keeps the post',()=>{
 const f=fixture(),a=join(f),b=join(f,'Second','second-invite','second-session');
 open(f);
 const {id}=f.room.action(a,{type:'message',text:'Still here'});
 f.room.action(a,{type:'report',id});
 f.room.action(b,{type:'report',id});
 f.room.action(a,{type:'report',id,reported:false});
 assert.equal(f.room.snapshot(a).messages[0].reported,false);
 assert.equal(f.room.snapshot(b).messages[0].reported,true);
 const reviewed=f.room.admin({type:'dismiss-reports',id});
 assert.equal(reviewed.reports.length,0);
 assert.equal(reviewed.messages[0].text,'Still here');
});

test('saving the advertised opening keeps the live doors and timer separate',()=>{
 const f=fixture();
 const board={title:'First Round Proper',date:'Saturday 7 November',hours:'11am–11pm',followingTitle:'Monday’s Draw',followingDetails:'Details to follow'};
 f.room.admin({type:'chalkboard',board});
 assert.deepEqual(f.room.doors(),{open:false,next:'Opening time to be announced',until:0,chalkboard:board});
 open(f);
 const {until}=f.room.doors();
 f.room.admin({type:'chalkboard',board:{...board,heading:'BARRY’S MATCHDAY',hours:'Noon–11pm'}});
 assert.equal(f.room.doors().chalkboard.heading,'BARRY’S MATCHDAY');
 f.room.admin({type:'chalkboard',board});
 assert.equal(f.room.doors().chalkboard.heading,'BARRY’S MATCHDAY');
 assert.equal(f.room.doors().until,until);
 assert.equal(f.room.doors().open,true);
 f.room.admin({type:'doors',open:false});
 assert.equal(f.room.doors().next,'Next matchday');
});

test('closed-room reading excludes removed messages and private member data',()=>{
 const f=fixture(),a=join(f);
 open(f);
 f.room.action(a,{type:'message',text:'See you next time'});
 assert.throws(()=>f.room.readClosed(),e=>e.status===409);
 f.room.admin({type:'doors',open:false,next:'Tomorrow'});
 const view=f.room.readClosed();
 assert.equal(view.you,null);
 assert.equal(view.messages[0].text,'See you next time');
 assert.deepEqual(Object.keys(view.messages[0]).sort(),['at','campaign','hearts','id','name','replyTo','text']);
});

test('public walk-ins accept fresh browsers and more than ten guests during an opening',()=>{
 const f=fixture();
 const claim={name:'Lab Pigeon',callSign:'TF2AC 01001',custodian:'Example Town',fixture:'Example Town v Example United'};
 f.room.admin({type:'doors',open:true,walkIn:true,until:f.now()+3600000,next:'Tomorrow'});
 const first=f.room.walkIn(claim,'browser',true);
 const kept=f.room.walkIn(claim,'home-screen',true);
 assert.notEqual(first.id,kept.id);
 assert.equal(f.room.snapshot('browser').you.id,first.id);
 assert.equal(f.room.snapshot('home-screen').you.moderator,false);
 for(let i=2;i<=12;i++)f.room.walkIn({...claim,callSign:'TF2AC '+String(1000+i).padStart(5,'0')},'guest-'+i,true);
 f.room.action('home-screen',{type:'message',text:'Home Screen reporting in'});
 f.room.admin({type:'suspend',id:first.id});
 assert.throws(()=>f.room.snapshot('home-screen'),e=>e.status===401);
 assert.throws(()=>f.room.walkIn(claim,'another-browser',true),e=>e.status===403);
 f.room.admin({type:'doors',open:false,next:'Tomorrow'});
 assert.throws(()=>f.room.walkIn({...claim,callSign:'TF2AC 01099'},'closed',true),e=>e.status===403);
});

test('walk-ins can update their own Campaign name for future Flight Path posts',()=>{
 const f=fixture(),other=join(f,'Another Pigeon','other-invite','other-session');
 const claim={name:'Pigeon 03120',callSign:'TF2AC 03120',origin:'Starting Athletic',custodian:'Example Town',fixture:'Example Town v Example United'};
 f.room.admin({type:'doors',open:true,walkIn:true,until:f.now()+3600000,next:'Tomorrow'});
 const {id}=f.room.walkIn(claim,'session',true);
 const flightPath={stops:[null,{lat:52,lon:-1,short:'Example Town'}],flights:[{stop:1,status:'LANDED'}]};
 f.room.action('session',{type:'message',text:'Before updating',flightPath});
 const nameClaim={callSign:claim.callSign,name:'Renamed Pigeon'};
 assert.throws(()=>f.room.syncCampaignName(other,nameClaim),{status:403});
 assert.throws(()=>f.room.syncCampaignName('session',{...nameClaim,callSign:'TF2AC 03121'}),{status:403});
 assert.throws(()=>f.room.syncCampaignName('session',{...nameClaim,name:'x'.repeat(21)}),{status:400});
 const updated=f.room.syncCampaignName('session',nameClaim);
 assert.equal(updated.you.id,id);
 assert.equal(updated.you.name,'Renamed Pigeon');
 assert.equal(updated.you.campaign.origin,claim.origin);
 f.room.action('session',{type:'message',text:'After updating',flightPath});
 const posts=f.room.snapshot('session').messages;
 assert.deepEqual(posts.map(post=>[post.name,post.hasFlightPath]),[['Pigeon 03120',true],['Renamed Pigeon',true]]);
});

test('Flight Paths are optional per post, rounded at Home, and follow room visibility and removal',()=>{
 const f=fixture();
 const claim={name:'Checky',callSign:'TF2AC 01001',origin:'Starting Athletic',custodian:'Example Town',fixture:'Example Town v Example United'};
 f.room.admin({type:'doors',open:true,walkIn:true,until:f.now()+3600000,next:'Tomorrow'});
 f.room.walkIn(claim,'session');
 const flightPath={stops:[
  {lat:51.6332,lon:-.5559,short:'Private Home',postcode:'HP7 0EJ'},
  {lat:52.4,lon:-1.3,short:'Example Town',next:true}
 ],flights:[{stop:1,status:'NEXT FLIGHT'}],milesFlown:1234};
 const plain=f.room.action('session',{type:'message',text:'Ordinary post',campaignOrigin:'Ignored origin'});
 assert.throws(()=>f.room.action('session',{type:'message',text:'Bad attachment',
  flightPath:{...flightPath,stops:[flightPath.stops[0],{...flightPath.stops[1],short:'CV12 8NN'}]}
 }),/unavailable/);
 const attached=f.room.action('session',{type:'message',text:'Look at this route',flightPath,campaignOrigin:'Ignored origin'});
 const [first,second]=f.room.snapshot('session').messages;
 assert.equal(first.hasFlightPath,undefined);
 assert.equal(first.campaign.origin,claim.origin);
 assert.equal(second.hasFlightPath,true);
 assert.deepEqual(second.campaign,{callSign:claim.callSign,origin:claim.origin,custodian:claim.custodian,fixture:claim.fixture});
 assert.equal(second.flightPath,undefined);
 assert.throws(()=>f.room.flightPath(attached.id,'',true),{status:401});
 assert.throws(()=>f.room.flightPath(plain.id,'session',true),{status:404});
 const saved=f.room.flightPath(attached.id,'session',true);
 assert.deepEqual(saved.stops[0],{lat:51.5,lon:-.5,short:'Home area',approximate:true});
 assert.deepEqual(saved.stops[1],flightPath.stops[1]);
 assert.equal(saved.milesFlown,1234);
 const oldClaim={...claim,callSign:'TF2AC 01002',origin:undefined};
 f.room.walkIn(oldClaim,'old-session');
 const legacy=f.room.action('old-session',{type:'message',text:'Earlier route',campaignOrigin:claim.origin,flightPath:{...flightPath,milesFlown:undefined}});
 const oldSession=f.room.snapshot('old-session');
 assert.equal(oldSession.you.campaign.origin,undefined);
 assert.equal(oldSession.messages.at(-1).campaign.origin,claim.origin);
 assert.equal(f.room.flightPath(legacy.id,'session',true).milesFlown,undefined);
 const invalidMileage=f.room.action('session',{type:'message',text:'Invalid mileage',flightPath:{...flightPath,milesFlown:'HP7 0EJ'}});
 assert.equal(f.room.flightPath(invalidMileage.id,'session',true).milesFlown,undefined);
 assert.equal(JSON.stringify(saved).includes('HP7 0EJ'),false);
 f.room.admin({type:'doors',open:false,next:'Tomorrow'});
 const closedPost=f.room.readClosed().messages[1];
 assert.equal(closedPost.hasFlightPath,true);
 assert.deepEqual(closedPost.campaign,second.campaign);
 assert.deepEqual(f.room.flightPath(attached.id,'',true),saved);
 f.room.admin({type:'delete',id:attached.id});
 assert.equal(f.room.snapshot('session').messages[1].hasFlightPath,undefined);
 assert.throws(()=>f.room.flightPath(attached.id,'',true),{status:404});
});

test('Trophy Cabinet snapshots contain only earned mat IDs and follow their post through closure and removal',()=>{
 const f=fixture(),other=join(f,'Another Pigeon','other-invite','other-session');
 const claim={name:'Checky',callSign:'TF2AC 01001',custodian:'Example Town',fixture:'Example Town v Example United'};
 f.room.admin({type:'doors',open:true,walkIn:true,until:f.now()+3600000,next:'Tomorrow'});
 f.room.walkIn(claim,'session');
 assert.throws(()=>f.room.action(other,{type:'message',text:'Test',trophyCabinet:['01']}),/from your Campaign/);
 for(const invalid of [null,{},['00'],['28'],['03','03'],['https://example.test/01'],[1]]){
  assert.throws(()=>f.room.action('session',{type:'message',text:'Test',trophyCabinet:invalid}),/Trophy Cabinet is unavailable/);
 }
 const matIds=['08','01'];
 const flightPath={stops:[null,{lat:52,lon:-1,short:'Example Town'}],flights:[{stop:1,status:'LANDED'}]};
 const first=f.room.action('session',{type:'message',text:'Two trophies',trophyCabinet:matIds,flightPath});
 matIds.push('19');
 const second=f.room.action('session',{type:'message',text:'Three trophies',trophyCabinet:matIds});
 f.room.action('session',{type:'message',text:'Empty cabinet',trophyCabinet:[]});
 const history=f.room.snapshot(other).messages;
 assert.deepEqual(history.map(m=>m.trophyCabinet),[['01','08'],['01','08','19'],[]]);
 assert.equal(history[0].hasFlightPath,true);
 assert.equal(history[0].name,'Checky');
 f.room.admin({type:'doors',open:false,next:'Tomorrow'});
 assert.deepEqual(f.room.readClosed().messages[0].trophyCabinet,['01','08']);
 f.room.action('session',{type:'delete-own',id:first.id});
 f.room.admin({type:'delete',id:second.id});
 assert.deepEqual(f.room.snapshot(other).messages.map(m=>m.trophyCabinet),[undefined,undefined,[]]);
 assert.deepEqual(f.room.readClosed().messages.map(m=>m.trophyCabinet),[[]]);
});

test('only the author can delete their post, even after the room closes',()=>{
 const f=fixture(),other=join(f,'Another Pigeon','other-invite','other-session');
 const claim={name:'Checky',callSign:'TF2AC 01001',custodian:'Example Town',fixture:'Example Town v Example United'};
 f.room.admin({type:'doors',open:true,walkIn:true,until:f.now()+3600000,next:'Tomorrow'});
 f.room.walkIn(claim,'session');
 const flightPath={stops:[null,{lat:52,lon:-1,short:'Example Town'}],flights:[{stop:1,status:'LANDED'}]};
 const {id}=f.room.action('session',{type:'message',text:'Changed my mind',flightPath});
 const {id:reply}=f.room.action(other,{type:'message',text:'Still a reply',replyTo:id});
 f.room.action(other,{type:'heart',id,liked:true});
 f.room.action(other,{type:'report',id});
 assert.throws(()=>f.room.action(other,{type:'delete-own',id}),{status:404});
 f.room.admin({type:'doors',open:false,next:'Tomorrow'});
 assert.deepEqual(f.room.action('session',{type:'delete-own',id}),{id});
 assert.deepEqual(f.room.action('session',{type:'delete-own',id}),{id});
 const [removed,remaining]=f.room.snapshot(other).messages;
 assert.equal(removed.text,'Message deleted by its author');
 assert.equal(removed.hearts,0);
 assert.equal(removed.reported,false);
 assert.equal(removed.hasFlightPath,undefined);
 assert.equal(remaining.id,reply);
 assert.equal(remaining.replyTo,id);
 assert.deepEqual(f.room.readClosed().messages.map(m=>m.id),[reply]);
 assert.throws(()=>f.room.flightPath(id,other,true),{status:404});
});

test('verified progression updates future posts in place and rejects delayed or mismatched refreshes',()=>{
 const f=fixture(Date.UTC(2026,11,5));
 const hash='existing-session';
 const openRoom=()=>f.room.admin({type:'doors',open:true,walkIn:true,until:f.now()+3600000});
 openRoom();
 const claim={name:'Flappy',callSign:'TF2AC 02200',origin:'Barking FC',custodian:'Plymouth Argyle',fixture:'Fixture to be announced'};
 const participant=f.room.walkIn(claim,hash,true);
 const old=f.room.action(hash,{type:'message',text:'Old round'});
 f.room.action(hash,{type:'heart',id:old.id,liked:true});
 f.advance(3*DAY);
 openRoom();
 const binding=f.room.campaignBinding(hash);
 const newer={revision:f.now(),custodian:'Crewe Alexandra',fixture:'Crewe Alexandra v Notts C'};
 assert.equal(f.room.refreshCompetition(hash,binding,newer),true);
 assert.equal(f.room.refreshCompetition(hash,binding,{...claim,revision:newer.revision-1}),false);
 assert.equal(f.room.refreshCompetition(hash,binding,{...claim,revision:newer.revision}),false);
 assert.throws(()=>f.room.refreshCompetition(hash,{...binding,origin:'Another FC'},newer),/saved Campaign/);
 assert.throws(()=>f.room.refreshCompetition(hash,{...binding,callSign:'TF2AC 00000'},newer),/saved Campaign/);
 const corrected={...newer,revision:newer.revision+1,fixture:'Notts C v Crewe Alexandra'};
 const reply=f.room.action(hash,{type:'message',text:'New round',replyTo:old.id},{binding,metadata:corrected});
 const snapshot=f.room.snapshot(hash);
 assert.equal(snapshot.you.id,participant.id);
 assert.equal(snapshot.you.name,claim.name);
 assert.deepEqual(snapshot.you.campaign,{callSign:claim.callSign,origin:claim.origin,custodian:corrected.custodian,fixture:corrected.fixture});
 assert.equal(snapshot.messages[0].campaign.custodian,claim.custodian);
 assert.equal(snapshot.messages[0].hearts,1);
 assert.equal(snapshot.messages.find(m=>m.id===reply.id).replyTo,old.id);
 assert.equal(snapshot.messages[1].campaign.fixture,corrected.fixture);
 f.room.admin({type:'doors',open:false});
 assert.equal(f.room.refreshCompetition(hash,binding,{...corrected,revision:corrected.revision+1}),true);
 assert.throws(()=>f.room.action(hash,{type:'message',text:'Closed'}),/closed/);
 f.room.admin({type:'suspend',id:participant.id});
 assert.throws(()=>f.room.refreshCompetition(hash,binding,corrected),/expired/);
 f.advance(7*DAY);
 assert.throws(()=>f.room.refreshCompetition(hash,binding,corrected),/expired/);
});

test('server resolver coalesces requests, ignores older feeds, and never takes browser fixture fields',async()=>{
 const {readFileSync}=await import('node:fs');
 const {campaignResolver}=await import('../boot-room-worker/competition.mjs');
 const data=JSON.parse(readFileSync(new URL('../competition.json',import.meta.url),'utf8'));
 let wall=0, fetches=0;
 const resolve=campaignResolver(async(url,options)=>{
  assert.equal(url,'https://tinfoilfacup.com/competition.json');
  assert.equal(options.cache,'no-store');
  fetches++;
  return Response.json(data);
 },()=>wall);
 const [a,b]=await Promise.all([resolve('Barking FC'),resolve('Barking FC')]);
 assert.equal(fetches,1);
 assert.equal(a,b);
 assert.equal(a.custodian,'Crewe Alexandra');
 assert.equal(a.fixture,'Crewe Alexandra v Notts C');
 assert.equal(await resolve('Unknown Origin FC'),null);
 wall+=60000;
 data.updated_at=new Date(a.revision-1).toISOString();
 data.fixtures={sample:{home:'Fake Home',away:'Fake Away'}};
 assert.equal(await resolve('Barking FC'),a);
 assert.equal(fetches,2);
});
