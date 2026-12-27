"""One shared Liquipedia match feed for all Zipline visitors."""
import asyncio
import logging
import hashlib
import re
import time
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote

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
    def __init__(self, event=""):
        self.event = event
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
            r["event"] = r["event"] or self.event
            if len(r["teams"]) == 2 and r["start"] and r["event"]:
                r["teams"] = [t or "TBD" for t in r["teams"]]
                identity = str(r["start"]) + "|" + r["event"] + "|" + "|".join(sorted(r["teams"]))
                r["room"] = hashlib.sha256(identity.encode()).hexdigest()[:24]
                self.matches.append(r)
            self.row = None


def reconcile(rows, html):
    """Match local tournament cards only when time, round and known teams agree."""
    local = Ticker(rows[0]["event"])
    local.feed(html)
    channels = list(dict.fromkeys(re.findall(
        r'href="(https://(?:www\.)?twitch\.tv/[a-zA-Z0-9_]{2,30})/?"', html)))[:4]
    # Resolve exact slots first. An ambiguous time shift never overrides a known pair.
    def compatible(r, m):
        return (r["detail"].casefold() == m["detail"].casefold()
                and abs(m["start"]-r["start"]) <= 3600
                and all(t == "TBD" or t in m["teams"] for t in r["teams"]))

    def apply(row, match):
        if "TBD" in row["teams"] and "TBD" not in match["teams"]:
            links = row.get("links", [])
            row.update(match)
            row["links"] = match["links"] or links
        if not row.get("links") and row["status"] != "done":
            row["links"] = match["links"] or channels.copy()

    remaining = list(rows)
    cards = list({m["room"]:m for m in local.matches}.values())
    for exact in (True, False):
        def fits(r, m):
            return compatible(r, m) and (not exact or r["start"] == m["start"])
        for row in sorted(remaining, key=lambda r:r["teams"].count("TBD")):
            options = [m for m in cards if fits(row, m)]
            if len(options) != 1:
                continue
            match = options[0]
            if any(r is not row and fits(r, match) and r["teams"].count("TBD") <= row["teams"].count("TBD")
                   for r in remaining):
                continue
            apply(row, match)
            remaining.remove(row)
            cards.remove(match)
    # Parallel anonymous slots are interchangeable only as a complete set.
    for row in list(remaining):
        if row not in remaining or row["teams"] != ["TBD","TBD"]:
            continue
        slots = [r for r in remaining if (r["start"],r["detail"],r["teams"]) ==
                 (row["start"],row["detail"],row["teams"])]
        options = [m for m in cards if compatible(row,m) and m["start"] == row["start"]]
        if len(slots) == len(options) and all("TBD" not in m["teams"] for m in options):
            for slot, match in zip(slots, options):
                apply(slot, match)
                remaining.remove(slot)
                cards.remove(match)


_page_cache = {}


async def tournament_cards(client, rows):
    now = time.time()
    groups = {}
    for row in rows:
        page = urlsplit(row.get("page", "")).path
        if (row["status"] != "done" and page.startswith("/deadlock/")
                and -43200 <= now-row["start"] <= 21600):
            groups.setdefault(page, []).append(row)
    for page in list(_page_cache):
        if now-_page_cache[page][0] > 300:
            del _page_cache[page]
    targets = sorted(groups, key=lambda page:min(abs(now-r["start"]) for r in groups[page]))
    fetched = 0
    for page in targets:
        group = groups[page]
        if not any("TBD" in r["teams"] or not r.get("links") for r in group):
            continue
        try:
            if fetched >= 3:
                if page in _page_cache:
                    reconcile(group, _page_cache[page][1])
                continue
            fetched += 1
            await asyncio.sleep(2)
            res = await client.get(API, params={"action":"parse","page":unquote(page[10:]),
                "prop":"text","format":"json"}, headers=HEADERS, timeout=10)
            res.raise_for_status()
            html = res.json()["parse"]["text"]["*"]
            if "match-ticker-card" not in html:
                raise ValueError("No tournament cards")
            reconcile(group, html)
            _page_cache[page] = (now, html)
        except Exception as exc:
            log.warning("Tournament cards unavailable: %s", exc)
            if page in _page_cache:
                reconcile(group, _page_cache[page][1])


async def collect(client):
    response = await client.get(API, params={"action":"parse","page":"Liquipedia:Matches",
                                "prop":"text","format":"json"}, headers=HEADERS, timeout=20)
    response.raise_for_status()
    ticker = Ticker()
    ticker.feed(response.json()["parse"]["text"]["*"])
    if not ticker.matches:
        raise ValueError("Liquipedia returned no readable series")
    await tournament_cards(client, ticker.matches)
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
            await verify_streams(client, data, last)
            settle_series(data, last)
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
            radar=await site.get(client,"live/radar") or {}
            for m in data["matches"]:
                signal=radar.get(m["room"],{})
                if (m["status"]=="live" and not m.get("map",{}).get("game")
                        and signal.get("scores")==m["scores"] and time.time()-signal.get("updated",0)<165):
                    m["map"]={**m.get("map",{}),**signal["map"]}
            last = data
            if not await site.put(client, PATH, data):
                raise RuntimeError("esports feed write failed")
            delay = 60
        except Exception as exc:
            log.warning("Match feed refresh failed: %s", exc)
            delay = min(900, max(120, delay*2))


def title_match(rows, title):
    """Require one unambiguous pair on this specific channel."""
    found = []
    for row in rows:
        teams = row["teams"]
        if any(t.casefold() in {"tbd","unknown","bye"} or len(t)<2 for t in teams):
            continue
        hits = [re.search(r"(?<!\w)" + r"[\s_-]+".join(map(re.escape,t.split())) + r"(?!\w)", title, re.I) for t in teams]
        if not all(hits):
            continue
        first, second = sorted(hits,key=lambda h:h.start())
        if first.end()>second.start():
            continue
        middle = title[first.end():second.start()].strip()
        score = re.fullmatch(r"[\[(]?\s*(\d)\s*[:\-]\s*(\d)\s*[\])]?",middle)
        if not score and not re.fullmatch(r"(?:vs?\.?|versus|[-—–⚔])",middle,re.I):
            continue
        scores = list(score.groups()) if score else None
        if scores and first is hits[1]:
            scores.reverse()
        found.append((row,scores))
    return found[0] if len(found)==1 else (None,None)


async def verify_streams(client, feed, last):
    now = feed["updated"]
    pending = {r["room"] for r in last.get("matches",[]) if r.get("status")=="pending"}
    groups = {}
    for row in feed["matches"]:
        if row["room"] in pending and row["status"]!="done":
            row["status"]="pending"
        if row["status"]=="done" or not -1800 <= now-row["start"] <= 6*3600:
            continue
        for link in row.get("links",[]):
            channel = re.fullmatch(r"https://(?:www\.)?twitch\.tv/(\w{2,30})/?",link,re.I)
            if channel:
                groups.setdefault(channel[1].lower(),[]).append(row)
                break
    prior = {m["room"]:m for m in last.get("matches",[]) if m.get("verified")}
    async def check(channel, rows):
        try:
            async def source(name):
                async def fetch(method):
                    response=await client.get(f"https://decapi.me/twitch/{method}/{name}",timeout=6)
                    response.raise_for_status()
                    return response.text.strip()
                uptime,title=await asyncio.gather(fetch("uptime"),fetch("title"))
                if not re.search(r"\d+ (?:day|hour|minute|second)",uptime):
                    return None,None,uptime,name
                return (*title_match(rows,title),uptime,name)
            channels=[channel]
            # Official multilingual broadcasts often share the base channel.
            base=re.sub(r"_(?:en|ru|es|fr|pt|de|br)$","",channel)
            if base!=channel:
                channels.append(base)
            replies=await asyncio.gather(*(source(c) for c in channels),return_exceptions=True)
            valid=[r for r in replies if isinstance(r,tuple) and r[0]]
            if not valid:
                if all(isinstance(r,tuple) and "offline" in r[2].lower() for r in replies):
                    for row in rows:
                        if row["status"]=="live":
                            row["status"]="pending"
                    return
                raise ValueError("unmatched title")
            current,scores,_,name=max(valid,key=lambda r:(r[0]["start"],sum(map(int,r[1])) if r[1] else -1))
            current["broadcast"]=name
            for other,_,_,alias in valid:
                url="https://www.twitch.tv/"+alias
                if other is current and url not in current["links"]:
                    current["links"].append(url)

            current["verified"]=now
        except Exception as exc:
            log.warning("Stream verification unavailable for %s: %s",channel,type(exc).__name__)
            current = next((r for r in rows if now-prior.get(r["room"],{}).get("verified",0)<300),None)
            if not current:
                return
            old = prior[current["room"]]
            current["verified"]=old["verified"]
            scores=old["scores"]
        current["status"]="live"
        if scores and (not all(current["scores"]) or sum(map(int,scores))>sum(int(s) for s in current["scores"] if s.isdigit())):
            current["scores"]=scores
        old=prior.get(current["room"],{})
        previous=old.get("scores",[])
        if len(previous)==2 and all(str(v).isdigit() for v in previous):
            if sum(map(int,previous))>sum(int(v) for v in current["scores"] if str(v).isdigit()):
                current["scores"]=previous
        for row in rows:
            if row is current:
                continue
            if row["status"]=="live" or (row["start"]<current["start"] and row["event"]==current["event"]):
                row["status"]="pending"
    await asyncio.gather(*(check(c,rows) for c,rows in list(groups.items())[:10]))

def settle_series(feed, previous):
    """A channel can remain online between series. Keep confirmed scores until the official result."""
    finals = {m["room"]: m for m in previous.get("matches", []) if m.get("status") == "done"}
    for row in feed["matches"]:
        if row["status"] == "done":
            continue
        old = finals.get(row["room"])
        if old:
            row.update(status="done", scores=old["scores"], links=old.get("links", []))
            continue
        fmt = re.search(r"\b(?:bo\s*|best\s+of\s+)(\d{1,2})\b", row.get("detail", ""), re.I)
        scores = row.get("scores") or []
        if not fmt or len(scores) != 2 or not all(str(x).isdigit() for x in scores):
            continue
        n = int(fmt[1])
        a, b = map(int, scores)
        if not n or a + b > n:
            continue
        finished = (a + b == n) if n % 2 == 0 else (max(a, b) == n // 2 + 1)
        if finished:
            row["status"] = "done"
            row["links"] = [url for url in row.get("links", []) if "twitch.tv/videos/" in url]
