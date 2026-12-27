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
    watchers={}
    while time.time()<deadline:
        cycle=time.time()
        try:
            feed=await site.get(client,"live/esports") or {}
            current=[r for r in feed.get("matches",[]) if r.get("status")=="live"]
            games={r.get("map",{}).get("game") for r in current}-{None}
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
                        games.add(info["game"])
                        await site.put(client,"live/radar/"+r["room"],dict(updated=int(time.time()),scores=r["scores"],map=info))
            for mid in list(watchers):
                if mid not in games or watchers[mid].done():
                    watchers.pop(mid).cancel()
            for mid in sorted(games)[:2]:
                if mid not in watchers:
                    watchers[mid]=asyncio.create_task(objective_feed(client,site,mid,deadline))
        except Exception as exc:
            log.warning("Broadcast lookup: %s",type(exc).__name__)
        await asyncio.sleep(max(5,60-(time.time()-cycle)))

    for task in watchers.values():
        task.cancel()


# The first broadcast tick contains the complete create set. Team rows delimit
# the snapshot even when no guardians remain on either side.
def snapshot_query():
    tables = ["CNPC_TrooperBoss", "CNPC_Boss_Tier2", "CCitadel_Destroyable_Building", "CCitadelTeam"]
    return " UNION ALL ".join(
        f'SELECT tick,delta_type,{i} AS tier,"m_iTeamNum" AS team,' +
        ('"m_iHealth"' if i<3 else '"m_nBossesMax"') + ' AS hp,' +
        ('"m_iLane"' if i<2 else 'NULL') + ' AS lane,' +
        ('"CBodyComponent__m_cellX" AS cx,"CBodyComponent__m_cellY" AS cy,"CBodyComponent__m_vecX" AS vx,"CBodyComponent__m_vecY" AS vy'
         if i==2 else 'NULL AS cx,NULL AS cy,NULL AS vx,NULL AS vy') + ' FROM '+table
        for i,table in enumerate(tables))


def initial_buildings(rows):
    """Infer absence only from a complete, in-progress three-lane baseline."""
    if not rows or rows[0].get("tick",0)<1800:
        return {}
    teams=set()
    seen=set()
    for r in rows:
        if r.get("delta_type")!="create" or r.get("tick")!=rows[0]["tick"]:
            return {}
        team,tier=r.get("team"),r.get("tier")
        if tier==3:
            if team in (2,3) and r.get("hp")==15:
                teams.add(team)
            continue
        if team not in (2,3) or not isinstance(r.get("hp"),int):
            return {}
        side=team-2
        if tier in (0,1):
            lane={1:1,4:3,6:4}.get(r.get("lane"))
            if not lane:
                return {}
            bit=lane+4*tier
        elif tier==2 and all(r.get(k) is not None for k in ("cx","cy","vx","vy")):
            sign=1 if side==0 else -1
            x=sign*((r["cx"]-64)*512+r["vx"])
            y=sign*((r["cy"]-64)*512+r["vy"])
            if abs(x)>=4700 or y>=-3850:
                continue
            bit=10 if x<0 else 11
        else:
            return {}
        if r["hp"]>0:
            seen.add((side,bit))
    if teams!={2,3} or not seen:
        return {}
    return {(side,bit):(side,bit) in seen for side in (0,1) for bit in (1,3,4,5,7,8,10,11)}


async def baseline(client,mid):
    rows=[]
    async with client.stream("GET",BASE+"/demo/live/query",
                             params={"match_id":mid,"query":snapshot_query()},timeout=12) as res:
        res.raise_for_status()
        async for line in res.aiter_lines():
            if not line.startswith("data:"):
                continue
            r=json.loads(line[5:])
            if not isinstance(r,dict) or not isinstance(r.get("tick"),int) or r.get("error"):
                return {}
            if rows and r["tick"]>=rows[0]["tick"]+32:
                return initial_buildings(rows)
            if r.get("delta_type")=="create":
                rows.append(r)
            if len(rows)>80:
                break
    return {}


async def objective_feed(client,site,mid,deadline):
    """One persistent, monotonic building snapshot per live game."""
    path=f"live/objectives/{mid}"
    bits=(1,3,4,5,7,8,10,11)
    old=await site.get(client,path) or {}
    states=dict(old.get("states") or {})
    patrons=dict(old.get("patrons") or {})
    changed=asyncio.Event()

    def mark(side,bit,alive):
        if bit not in bits or side not in (0,1):
            return
        key=f"{side}:{bit}"
        if states.get(key) is False or states.get(key)==alive:
            return
        states[key]=alive
        changed.set()

    def mask(side,value):
        if isinstance(value,int) and value>=0:
            for bit in bits:
                mark(side,bit,bool(value & (1<<bit)))

    async def stream(sql):
        while time.time()<deadline:
            try:
                async with client.stream("GET",BASE+"/demo/live/query",params={"match_id":mid,"query":sql},timeout=50) as r:
                    r.raise_for_status()
                    async for line in r.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        row=json.loads(line[5:])
                        if not isinstance(row,dict):
                            continue
                        if row.get("error"):
                            if row.get("status")==400:
                                return
                            break
                        mask(0,row.get("amber"))
                        mask(1,row.get("sapphire"))
                        team=row.get("team")
                        if team not in (2,3):
                            continue
                        side=team-2
                        if "phase" in row:
                            hp,maximum=row.get("hp"),row.get("maximum")
                            if isinstance(hp,int) and isinstance(maximum,int) and maximum>0:
                                phase=str(row["phase"])[:2]
                                value=dict(hp=max(0,hp),maximum=maximum,phase=phase)
                                if patrons.get("t"+str(side))!=value:
                                    patrons["t"+str(side)]=value
                                    changed.set()
                            continue
                        if (row.get("bits") or 0)>255:
                            mask(side,row["bits"])
                        if "lost" in row:
                            mark(side,row["lost"],False)
                        if row.get("tier")==2 and isinstance(row.get("hp"),int) and row.get("cx") is not None and row.get("cy") is not None:
                            sign=1 if side==0 else -1
                            x=sign*((row["cx"]-64)*512+(row.get("vx") or 0))
                            y=sign*((row["cy"]-64)*512+(row.get("vy") or 0))
                            if abs(x)<4700 and y<-3850:
                                mark(side,10 if x<0 else 11,row["hp"]>0)
                        if row.get("lane") in (1,4,6) and isinstance(row.get("hp"),int):
                            bit={1:1,4:3,6:4}[row["lane"]]+4*row["tier"]
                            mark(side,bit,row["hp"]>0)
            except Exception as exc:
                log.debug("Building feed %s: %s",mid,type(exc).__name__)
            await asyncio.sleep(45)

    queries=[
        'SELECT tick,"m_iTeamNum" AS team,"m_iHealth" AS hp,"m_iMaxHealth" AS maximum,"m_eAliveState" AS phase FROM CNPC_Boss_Tier3',
        'SELECT tick, objective_mask_team0 AS amber, objective_mask_team1 AS sapphire FROM ObjectiveMaskEvent',
        'SELECT tick,"m_iTeamNum" AS team,"m_nBossesAlive" AS bits FROM CCitadelTeam',
        'SELECT tick,objective_team AS team,objective_mask_change AS lost FROM BossKilledEvent',
        'SELECT tick,2 AS tier,"m_iTeamNum" AS team,"m_iHealth" AS hp,"CBodyComponent__m_cellX" AS cx,"CBodyComponent__m_cellY" AS cy,"CBodyComponent__m_vecX" AS vx,"CBodyComponent__m_vecY" AS vy FROM CCitadel_Destroyable_Building',
        ' UNION ALL '.join(f'SELECT tick,{tier} AS tier,"m_iTeamNum" AS team,"m_iLane" AS lane,"m_iHealth" AS hp FROM {name}'
                           for tier,name in enumerate(("CNPC_TrooperBoss","CNPC_Boss_Tier2")))
    ]
    async def recover():
        while time.time()<deadline:
            try:
                snapshot=await asyncio.wait_for(baseline(client,mid),16)
                for (side,bit),alive in snapshot.items():
                    mark(side,bit,alive)
            except Exception as exc:
                log.debug("Building baseline %s: %s",mid,type(exc).__name__)
            await asyncio.sleep(60 if len(states)==16 else 18)

    tasks=[asyncio.create_task(stream(q)) for q in queries]
    tasks.append(asyncio.create_task(recover()))
    try:
        while time.time()<deadline:
            await changed.wait()
            await asyncio.sleep(.5)
            changed.clear()
            if not await site.put(client,path,dict(game=mid,states=states.copy(),patrons=patrons.copy(),updated=int(time.time()))):
                await asyncio.sleep(10)
                changed.set()
    finally:
        for task in tasks:
            task.cancel()
