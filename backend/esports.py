"""One shared Liquipedia match feed for all Zipline visitors."""
import asyncio
import logging
import hashlib
import re
import time
from html.parser import HTMLParser
from urllib.parse import urlsplit

API = "https://liquipedia.net/deadlock/api.php"
HEADERS = {"User-Agent": "ZiplineDeadlock/1.0 (https://github.com/trebushe1/zipline)",
           "Accept-Encoding": "gzip"}
PATH = "live/esports"
log = logging.getLogger("zipline.esports")


def stream(href):
    match = re.fullmatch(r"/deadlock/Special:Stream/twitch/([a-zA-Z0-9_]+)", href)
    if match:
        return "https://www.twitch.tv/" + match[1]
    if href.startswith("/deadlock/Special:Stream/"):
        return "https://liquipedia.net" + href
    u = urlsplit(href)
    if u.scheme == "https" and u.hostname in {"www.twitch.tv", "twitch.tv", "youtu.be",
                                              "www.youtube.com", "youtube.com", "kick.com"}:
        return href


class Ticker(HTMLParser):
    def __init__(self):
        super().__init__()
        self.matches = []
        self.section = None
        self.row = None
        self.stack = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if "data-match-ticker-type" in a:
            self.section = a["data-match-ticker-type"]
        classes = set((a.get("class") or "").split())
        if "match-ticker-card" in classes:
            self.stack.clear()
            self.row = dict(start=int(a.get("data-match-timestamp") or 0),
                            status="done" if self.section == "recent" else "next",
                            teams=[], logos=[], scores=[], links=[], event="", detail="")
        if tag == "img" and self.row and self.row["logos"] and self.inside("match-ticker-card__opponent"):
            src = a.get("src", "")
            if src.startswith("/commons/images/") and src.lower().endswith((".png", ".webp", ".jpg", ".svg")):
                variant = "dark" if self.inside("team-template-darkmode") else "light"
                self.row["logos"][-1][variant] = src
        if self.row is None or tag in {"img","br","hr","input","source","wbr","meta","link"}:
            return
        self.stack.append((tag, classes))
        if "match-ticker-card__opponent" in classes:
            self.row["teams"].append("")
            self.row["logos"].append({})
            self.row["scores"].append("")
        if tag == "a":
            href = a.get("href", "")
            if self.inside("match-ticker-card-tournament-name") and href.startswith("/deadlock/"):
                self.row["page"] = "https://liquipedia.net" + href
            if self.inside("match-info-links") and (link := stream(href)):
                if link not in self.row["links"]:
                    self.row["links"].append(link)

    def inside(self, name):
        return any(name in cls for _, cls in self.stack)

    def handle_data(self, text):
        s = text.strip()
        row = self.row
        if not s or row is None:
            return
        if self.inside("team-name") and row["teams"]:
            row["teams"][-1] = s
        elif self.inside("match-ticker-card__opponent-score") and row["scores"]:
            row["scores"][-1] = s
        elif self.inside("match-ticker-card-tournament-name"):
            row["event"] += s
        elif self.inside("match-ticker-card__header-info"):
            row["detail"] += s
        elif self.inside("match-button-cta-text") and s.lower() == "watch now" and row["status"] != "done":
            row["status"] = "live"

    def handle_endtag(self, tag):
        if not self.stack or self.stack[-1][0] != tag:
            return
        _, cls = self.stack.pop()
        if "match-ticker-card" in cls:
            r = self.row
            if len(r["teams"]) == 2 and r["start"] and r["event"]:
                r["teams"] = [t or "TBD" for t in r["teams"]]
                identity = str(r["start"]) + "|" + r["event"] + "|" + "|".join(sorted(r["teams"]))
                r["room"] = hashlib.sha256(identity.encode()).hexdigest()[:24]
                self.matches.append(r)
            self.row = None


async def collect(client):
    response = await client.get(API, params={"action":"parse","page":"Liquipedia:Matches",
                                "prop":"text","format":"json"}, headers=HEADERS, timeout=20)
    response.raise_for_status()
    ticker = Ticker()
    ticker.feed(response.json()["parse"]["text"]["*"])
    if not ticker.matches:
        raise ValueError("Liquipedia returned no readable series")
    logos = {}
    for match in ticker.matches:
        for name, pair in zip(match["teams"], match.pop("logos")):
            if pair and (name not in logos or "default" not in str(pair).lower()):
                logos[name] = pair
    return {"updated": int(time.time()), "matches":ticker.matches,
            "logos": [{"name":name, **pair} for name, pair in logos.items()]}


async def run(client, site, deadline):
    if not site.enabled:
        return
    last = await site.get(client, PATH) or {}
    delay = max(0, min(60, last.get("updated", 0) + 60 - time.time()))
    while time.time() + delay < deadline:
        await asyncio.sleep(delay)
        try:
            data = await collect(client)
            try:
                from .live_series import enrich
                await enrich(client, data, API, HEADERS)
            except Exception as exc:
                log.warning("Match details unavailable: %s", exc)
                prior = {m["room"]:m for m in last.get("matches",[]) if m.get("room")}
                for m in data["matches"]:
                    old = prior.get(m["room"], {})
                    if m["status"] == "live" and m["scores"] == old.get("scores"):
                        for field in ("map","rosters"):
                            if field in old:
                                m.setdefault(field,old[field])
            last = data
            if not await site.put(client, PATH, data):
                raise RuntimeError("esports feed write failed")
            delay = 60
        except Exception as exc:
            log.warning("Match feed refresh failed: %s", exc)
            delay = min(900, max(120, delay*2))
