"""Match a running tournament series to an open spectator game, never by title alone."""
import asyncio
import json
import logging
import re
import time
from datetime import datetime, timezone, timedelta
from urllib.parse import unquote, urlsplit

from . import config

log = logging.getLogger("zipline.series")
ACTIVE = "https://api.deadlock-api.com/v1/matches/active"


def key(name):
    return re.sub(r"[\W_]", "", name.casefold()).removeprefix("the")


def parse_page(text, row):
    teams = [key(n) for n in row["teams"]]
    if "tbd" in teams or len(set(teams)) < 2:
        return
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    for part in re.split(r"\{\{Opponent\|", text, flags=re.I)[1:]:
        name = key(re.split(r"[|}\n]", part)[0])
        if name not in teams:
            continue
        roster = [s.split("|")[0].strip() for s in re.findall(r"\{\{Person\|([^}]+)", part, re.I)
                  if not re.search("staff|coach|substitute", s, re.I)]
        if roster:
            row.setdefault("rosters", [[], []])[teams.index(name)] = roster[:10]
    for part in re.split(r"\{\{Match\s*\|",text, flags=re.I)[1:]:
        names = re.findall(r"\|opponent[12]\s*=\s*\{\{TeamOpponent\|([^|}\n]+)", part, re.I)[:2]
        if [key(n) for n in names] != teams:
            continue
        stamp = re.search(r"\|date\s*=\s*(\d{4}-\d\d-\d\d \d\d:\d\d)\s*\{\{(?:Abbr/)?([A-Z]+)",part)
        offsets = {"CET":1,"CEST":2,"UTC":0,"GMT":0,"MSK":3,"EST":-5,"EDT":-4,"PST":-8,"PDT":-7,"KST":9}
        if not stamp or stamp[2] not in offsets:
            continue
        when = datetime.strptime(stamp[1], "%Y-%m-%d %H:%M").replace(tzinfo=timezone(timedelta(hours=offsets[stamp[2]])))
        if abs(row["start"]-when.timestamp()) > 120:
            continue
        maps = []
        for number, body in re.findall(r"\|map(\d+)\s*=\s*\{\{Map\b(.*?)\}\}", part,re.S|re.I):
            fields = {k:v.strip() for k,v in re.findall(r"\|(\w+)\s*=([^|}\n]*)",body)}
            picks = [[fields.get(f"t{team}h{i}", "") for i in range(1,7)] for team in (1,2)]
            match = fields.get("matchid","")
            if fields.get("winner") or not (any(picks[0]+picks[1]) or match):
                continue
            maps.append({"number":int(number),"picks":picks,"side":fields.get("team1side",""),
                         "game":int(match) if re.fullmatch(r"[1-9]\d{5,11}", match) else None})
        if len(maps)==1:
            row["map"] = maps[0]


def match_game(row, active, ids):
    info = row.get("map", {})
    if info.get("game"):
        info["source"] = "organizer"
        return
    picks = [[ids.get(key(h)) for h in side] for side in info.get("picks",[])]
    if len(picks)!=2 or len(set(picks[0]+picks[1])-{None})!=12:
        return
    candidates = []
    for game in active:
        if game.get("winning_team") is not None or game.get("game_mode")!=1:
            continue
        if not row["start"]-900 <= game["start_time"] <= time.time()+60:
            continue
        lineups = [{p["hero_id"] for p in game["players"] if p["team"]==n} for n in (0,1)]
        for n in (0,1):
            if lineups[n]==set(picks[0]) and lineups[1-n]==set(picks[1]):
                candidates.append((game["match_id"],n))
    if len(candidates)==1:
        game, side = candidates[0]
        info.update(game=game,side=("amber","sapphire")[side],source="draft")


async def enrich(client, feed, api, headers):
    rows = [r for r in feed["matches"] if r["status"]=="live"]
    if not rows:
        return
    titles = set()
    for r in rows:
        title = unquote(urlsplit(r.get("page","")).path.removeprefix("/deadlock/")).replace("_"," ")
        r["titles"] = [title, title.rsplit("/",1)[0]]
        titles.update(r["titles"])
    await asyncio.sleep(2)
    res = await client.get(api, params={"action":"query","titles":"|".join(sorted(titles)[:50]),
        "prop":"revisions","rvprop":"content","rvslots":"main","format":"json","formatversion":2},
        headers=headers,timeout=12)
    res.raise_for_status()
    pages = {p["title"]:p["revisions"][0]["slots"]["main"]["content"]
             for p in res.json()["query"]["pages"] if p.get("revisions")}
    for row in rows:
        for title in set(row.pop("titles")):
            parse_page(pages.get(title,""),row)
    ids = {key(h["name"]):h["id"] for h in json.loads((config.ROOT/"data/heroes/index.json").read_text())["heroes"]}
    res = await client.get(ACTIVE, timeout=10)
    res.raise_for_status()
    games = res.json()
    for row in rows:
        match_game(row, games, ids)
