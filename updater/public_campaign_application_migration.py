"""Exact, reviewed one-way Public application migration for PR #777.

This is not a general exemption. Only the pinned pre-migration source and
the exact reviewed hunks can pass. Future migrations require separate review.
"""
import hashlib

BASE_SHA256 = 'd37dd0c24df260e96a5a73b34818d20f17365458ef953eefa8ae8bf91b911aa2'
COMPLETED_KICKOFF_HUNKS = (
    ('}\nfunction currentDisplayFixture(club){\n',
     "}\nfunction tinFoilPublicSameCompletedFixture(result,fixture){\n  return !!(result?.date&&fixture&&result.date===fixture.date&&\n    result.round===fixture.round&&result.home&&result.away&&\n    sameClubIdentity(result.home,fixture.home)&&sameClubIdentity(result.away,fixture.away));\n}\nfunction tinFoilPublicCompletedKickoff(result,replay){\n  const kickoff=row=>/^([01]\\d|2[0-3]):[0-5]\\d$/.test(row?.kickoff||'')&&\n    row.schedule_status!=='round_default'?row.kickoff:null;\n  const active=liveLookup('fixtures',result.home);\n  const archive=LIVE_COMPETITION_DATA?.round_fixtures?.[result.round];\n  const matching=[replay,active,...(Array.isArray(archive)?archive:[])]\n    .filter(row=>tinFoilPublicSameCompletedFixture(result,row));\n  const times=[...new Set(matching.map(kickoff).filter(Boolean))];\n  return kickoff(result)||(times.length===1?times[0]:'Kick-off TBC');\n}\nfunction currentDisplayFixture(club){\n"),
    ("      const rp=replayFixtureFor(club);\n      if(rp)return {tie:resultTeamLine(club),round:r.round||rp.round||'Replay',dateLabel:completedResultDateLabel({date:rp.date||r.date}),kickoff:rp.kickoff||r.kickoff||'Kick-off TBC',venue:replayVenue(rp),completed:true};\n    }\n    return {tie:resultTeamLine(club),round:r.round||club.entry_round||'FA Cup',dateLabel:completedResultDateLabel(r),kickoff:r.kickoff||(/Replay/i.test(r.round||'')?'Kick-off TBC':'15:00'),venue:completedResultVenue(r),completed:true};\n  }\n",
     "      const rp=replayFixtureFor(club);\n      if(tinFoilPublicSameCompletedFixture(r,rp))return {tie:resultTeamLine(club),round:r.round||rp.round||'Replay',dateLabel:completedResultDateLabel({date:rp.date||r.date}),kickoff:tinFoilPublicCompletedKickoff(r,rp),venue:replayVenue(rp),completed:true};\n    }\n    return {tie:resultTeamLine(club),round:r.round||club.entry_round||'FA Cup',dateLabel:completedResultDateLabel(r),kickoff:tinFoilPublicCompletedKickoff(r,null),venue:completedResultVenue(r),completed:true};\n  }\n"),
)
HUNKS = (*COMPLETED_KICKOFF_HUNKS,
    ("  for(const leaf of leaves){\n    if(!tinFoilStatsFixtureParts(leaf.textContent||''))continue;\n    const row=tinFoilStatsFindRenderedRow(leaf);\n",
     "  for(const leaf of leaves){\n    if(leaf.closest('#results')||!tinFoilStatsFixtureParts(leaf.textContent||''))continue;\n    const row=tinFoilStatsFindRenderedRow(leaf);\n"),
)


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
