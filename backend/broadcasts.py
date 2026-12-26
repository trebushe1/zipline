"""Discover public Valve spectator broadcasts outside the in-game watch list."""
import asyncio
import json
import logging
import re
import time
from .live_series import key

BASE="https://api.deadlock-api.com/v1/matches"
SQL='''SELECT entity_index AS id, "m_iszPlayerName" AS nick, "m_iTeamNum" AS team,
"m_PlayerDataGlobal__m_nHeroID" AS hero, "m_PlayerDataGlobal__m_iPlayerKills" AS kills,
"m_PlayerDataGlobal__m_iDeaths" AS deaths, "m_PlayerDataGlobal__m_iPlayerAssists" AS assists,
"m_PlayerDataGlobal__m_iGoldNetWorth" AS souls FROM CCitadelPlayerController'''
log=logging.getLogger("zipline.broadcast")
cache={}
bound={}


async def inspect(client, entry):
    players={}
    async with client.stream("GET",BASE+"/demo/live/query",params={
            "broadcast_url":entry["broadcast_url"],"query":SQL},timeout=35) as r:
        r.raise_for_status()
        async for line in r.aiter_lines():
            if not line.startswith("data:"):
                continue
            data=json.loads(line[5:])
            if data.get("error"):
                log.info("Unavailable broadcast %s: %s",entry["match_id"],str(data["error"])[:100])
                break
            if data.get("team") in (2,3) and data.get("hero") and data.get("nick"):
                players[data["id"]]=data
                if len(players)==12:
                    break
    sides=[[p for p in players.values() if p["team"]==n] for n in (2,3)]
    if all(len(side)==6 for side in sides):
        return sides


def identify(row, sides, names):
    roster=[{key(n) for n in side if len(key(n))>=3} for side in row.get("rosters",[])]
    draft=[{key(n) for n in side if n} for side in row.get("map",{}).get("picks",[])]
    results=[]
    for i in (0,1):
        teams=[sides[i],sides[1-i]]
        heroes=[{key(names.get(p["hero"],"")) for p in side} for side in teams]
        players=[{key(p["nick"]) for p in side} for side in teams]
        if len(draft)==2 and any(draft[j]-heroes[j] for j in (0,1)):
            continue
        if (len(draft)==2 and draft==heroes and all(len(h)==6 for h in heroes)) or (
                len(roster)==2 and all(len(players[j]&roster[j])>=4 for j in (0,1))):
            results.append((i,teams))
    return results[0] if len(results)==1 else None


async def discover(client,rows,active,names):
    if not rows:
        return
    response=await client.get(BASE+"/live/urls",timeout=8)
    response.raise_for_status()
    now=time.time()
    known={g["match_id"] for g in active}
    entries={g["match_id"]:g for g in response.json() if g["match_id"] not in known
             and g["updated_at"]>=max(now-3600,min(r["start"] for r in rows)-900)
             and re.fullmatch(r"https?://[\w.-]+\.steamcontent\.com/tv/\d+_\d+",g["broadcast_url"])}
    for mid in list(cache):
        if mid not in entries:
            cache.pop(mid)
            bound.pop(mid,None)
    async def probe(mid):
        try:
            sides=await asyncio.wait_for(inspect(client,entries[mid]),35)
        except Exception as exc:
            log.debug("Probe: %s",type(exc).__name__)
            sides=None
        cache[mid]=(now,sides)
    fresh=[mid for mid in entries if mid not in cache]
    retry=[mid for mid in entries if mid in cache and not cache[mid][1] and now-cache[mid][0]>180]
    order=lambda mid:(bool(entries[mid].get("lobby_id")),entries[mid]["updated_at"])
    queue=sorted(fresh,key=order,reverse=True)+sorted(retry,key=order,reverse=True)
    await asyncio.gather(*(probe(mid) for mid in queue[:8]))
    for row in rows:
        candidates=[]
        number=1+sum(int(s) for s in row["scores"] if str(s).isdigit())
        token=(row["room"],number)
        for mid,(_,sides) in cache.items():
            if not sides or entries[mid]["updated_at"]<row["start"]-900 or bound.get(mid,token)!=token:
                continue
            found=identify(row,sides,names)
            if found:
                candidates.append((mid,*found))
        if len(candidates)!=1:
            continue
        mid,i,teams=candidates[0]
        bound[mid]=token
        row["map"]=dict(number=number,game=mid,source="broadcast",side=("amber","sapphire")[i],
            picks=[[names.get(p["hero"],"") for p in team] for team in teams],
            players=[[p["nick"] for p in team] for team in teams])


async def monitor(client,site,deadline):
    """Run separately so slow spectator connections never stall schedule updates."""
    from . import config
    if not site.enabled:
        return
    names={h["id"]:h["name"] for h in json.loads((config.ROOT/"data/heroes/index.json").read_text())["heroes"]}
    while time.time()<deadline:
        cycle=time.time()
        try:
            feed=await site.get(client,"live/esports") or {}
            rows=[r for r in feed.get("matches",[]) if r.get("status")=="live" and
                  (r.get("rosters") or r.get("map",{}).get("picks")) and (not r.get("map",{}).get("game") or r["map"].get("source")=="broadcast")]
            if rows:
                for r in rows:
                    if r.get("map",{}).get("source")=="broadcast":
                        r.pop("map")
                active=await client.get(BASE+"/active",timeout=8)
                active.raise_for_status()
                await discover(client,rows,active.json(),names)
                for r in rows:
                    info=r.get("map",{})
                    if info.get("source")=="broadcast":
                        await site.put(client,"live/radar/"+r["room"],dict(updated=int(time.time()),scores=r["scores"],map=info))
        except Exception as exc:
            log.warning("Broadcast lookup: %s",type(exc).__name__)
        await asyncio.sleep(max(5,60-(time.time()-cycle)))
