"""Exact, reviewed one-way Public application migration for PR #777.

This is not a general exemption. Only the pinned pre-migration source and
the exact reviewed hunks can pass. Future migrations require separate review.
"""
import hashlib

BASE_SHA256 = '97a2c642309725d095d3ebd7cd7e398f284c60b10f00087dd592fd856ffbfa17'
HUNKS = [
    [
        "  if(!nf&&nextName==='Preliminary Round'){\n    nf=PRELIM_FIXTURES_BY_CLUB[club.name]||PRELIM_FIXTURES_BY_CLUB[String(club.name||'').replace(/\\s+(FC|AFC|CFC)$/,'')]||NEXT_FIXTURE_OVERRIDES[club.name]||NEXT_FIXTURE_OVERRIDES[String(club.name||'').replace(/\\s+(FC|AFC|CFC)$/,'')]||null;\n  }\n  const knownFixture=nf?(()=>{const k=resolveLiveFixtureForCarrier({home:nf.home,away:nf.away,date:nf.date,kickoff:nf.kickoff||'15:00',round:nf.round||nextName,conditional:!!nf.conditional},club);if(nf.venue&&nf.venue.postcode&&!/TBC/i.test(String(nf.venue.postcode)))k.venue={...nf.venue};return k;})():null;\n  const preview=LIVE_COMPETITION_DATA?.draw_preview;\n  const drawPreview=cr&&preview?.outgoing_round===progressionRound&&preview.target_round===nextName&&\n    LIVE_COMPETITION_DATA?.source_round===progressionRound?preview:null;\n  return {name:nextName,date:meta.date,drawDate:meta.drawDate,drawPreview,drawAnnouncement:(LIVE_COMPETITION_DATA?.draw_announcements||{})[nextName]||null,drawClub:club.name,knownFixture,fixturesUrl:FA_FIXTURES_URL};\n}\n\nfunction canonicalClubKey(name){\n  return String(name||'').toLowerCase()\n    .replace(/&/g,' and ')\n",
        "  if(!nf&&nextName==='Preliminary Round'){\n    nf=PRELIM_FIXTURES_BY_CLUB[club.name]||PRELIM_FIXTURES_BY_CLUB[String(club.name||'').replace(/\\s+(FC|AFC|CFC)$/,'')]||NEXT_FIXTURE_OVERRIDES[club.name]||NEXT_FIXTURE_OVERRIDES[String(club.name||'').replace(/\\s+(FC|AFC|CFC)$/,'')]||null;\n  }\n  if(cr&&tinFoilPublicSameCompletedFixture(cr,nf))nf=null;\n  const knownFixture=nf?(()=>{const k=resolveLiveFixtureForCarrier({home:nf.home,away:nf.away,date:nf.date,kickoff:nf.kickoff||'15:00',round:nf.round||nextName,conditional:!!nf.conditional},club);if(nf.venue&&nf.venue.postcode&&!/TBC/i.test(String(nf.venue.postcode)))k.venue={...nf.venue};return k;})():null;\n  const preview=LIVE_COMPETITION_DATA?.draw_preview;\n  const drawPreview=cr&&preview?.outgoing_round===progressionRound&&preview.target_round===nextName&&\n    LIVE_COMPETITION_DATA?.source_round===progressionRound?preview:null;\n  return {name:nextName,date:meta.date,drawDate:meta.drawDate,drawPreview,drawAnnouncement:(LIVE_COMPETITION_DATA?.draw_announcements||{})[nextName]||null,drawClub:club.name,knownFixture,fixturesUrl:FA_FIXTURES_URL};\n}\n\nfunction tinFoilPublicSameCompletedFixture(result,fixture){\n  return !!(result&&fixture&&result.date&&result.date===fixture.date&&\n    result.round===fixture.round&&result.home&&result.away&&\n    sameClubIdentity(result.home,fixture.home)&&sameClubIdentity(result.away,fixture.away));\n}\n\nfunction canonicalClubKey(name){\n  return String(name||'').toLowerCase()\n    .replace(/&/g,' and ')\n"
    ],
    [
        "  return Number.isNaN(d.getTime())?result.date:\n    d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});\n}\nfunction currentDisplayFixture(club){\n  const r=resultFor(club);\n  if(r){\n    if(/Replay/i.test(r.round||'')){\n      const rp=replayFixtureFor(club);\n      if(rp)return {tie:resultTeamLine(club),round:r.round||rp.round||'Replay',dateLabel:completedResultDateLabel({date:rp.date||r.date}),kickoff:rp.kickoff||r.kickoff||'Kick-off TBC',venue:replayVenue(rp),completed:true};\n    }\n    return {tie:resultTeamLine(club),round:r.round||club.entry_round||'FA Cup',dateLabel:completedResultDateLabel(r),kickoff:r.kickoff||(/Replay/i.test(r.round||'')?'Kick-off TBC':'15:00'),venue:completedResultVenue(r),completed:true};\n  }\n  const f=fixture(club);\n  return {tie:f.tie||'',round:displayedRound(club),dateLabel:f.dateLabel,kickoff:f.kickoff,venue:fixtureVenue(club),completed:false};\n",
        "  return Number.isNaN(d.getTime())?result.date:\n    d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});\n}\nfunction tinFoilPublicCompletedKickoff(r,rp){\n  if(rp&&rp.kickoff)return rp.kickoff;\n  if(r&&r.kickoff)return r.kickoff;\n  const fixture=r&&liveLookup('fixtures',r.home);\n  if(fixture?.kickoff&&tinFoilPublicSameCompletedFixture(r,fixture))return fixture.kickoff;\n  const archived=LIVE_COMPETITION_DATA?.round_fixtures?.[r?.round];\n  const kickoff=Array.isArray(archived)&&archived.find(f=>\n    f.kickoff&&tinFoilPublicSameCompletedFixture(r,f))?.kickoff;\n  return kickoff||'Kick-off TBC';\n}\nfunction currentDisplayFixture(club){\n  const r=resultFor(club);\n  if(r){\n    if(/Replay/i.test(r.round||'')){\n      const rp=replayFixtureFor(club);\n      if(rp)return {tie:resultTeamLine(club),round:r.round||rp.round||'Replay',dateLabel:completedResultDateLabel({date:rp.date||r.date}),kickoff:tinFoilPublicCompletedKickoff(r,rp),venue:replayVenue(rp),completed:true};\n    }\n    return {tie:resultTeamLine(club),round:r.round||club.entry_round||'FA Cup',dateLabel:completedResultDateLabel(r),kickoff:tinFoilPublicCompletedKickoff(r,null),venue:completedResultVenue(r),completed:true};\n  }\n  const f=fixture(club);\n  return {tie:f.tie||'',round:displayedRound(club),dateLabel:f.dateLabel,kickoff:f.kickoff,venue:fixtureVenue(club),completed:false};\n"
    ],
    [
        "  const leaves=[...document.querySelectorAll('*')].filter(e=>!e.children||e.children.length===0);\n  const seen=new Set();\n  for(const leaf of leaves){\n    if(!tinFoilStatsFixtureParts(leaf.textContent||''))continue;\n    const row=tinFoilStatsFindRenderedRow(leaf);\n    if(!row||seen.has(row))continue;\n    seen.add(row);\n",
        "  const leaves=[...document.querySelectorAll('*')].filter(e=>!e.children||e.children.length===0);\n  const seen=new Set();\n  for(const leaf of leaves){\n    if(leaf.closest('#results')||!tinFoilStatsFixtureParts(leaf.textContent||''))continue;\n    const row=tinFoilStatsFindRenderedRow(leaf);\n    if(!row||seen.has(row))continue;\n    seen.add(row);\n"
    ]
]

def apply_hunks(source):
    for before, after in HUNKS:
        if source.count(before) != 1:
            raise ValueError('Public application migration anchor missing or ambiguous')
        source = source.replace(before, after, 1)
    return source

def reviewed_application_migration(original, proposed):
    if hashlib.sha256(original.encode('utf-8')).hexdigest() != BASE_SHA256:
        return False
    return apply_hunks(original) == proposed
