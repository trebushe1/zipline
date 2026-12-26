"""Only the collector writes public chat. Never publish session credentials."""
import hashlib
import re
import time
from urllib.parse import parse_qsl

TTL = 180
MAX_MESSAGES = 100


class MatchChat:
    def __init__(self):
        self.names = {}
        self.last = {}
        self.rooms = {}
        self.valid = set()
        self.refresh = 0

    async def restore(self, site, client):
        self.rooms = await site.get(client, "live/matchChats") or {}

    async def prune(self, site, client):
        now = time.time()
        for room, rows in list(self.rooms.items()):
            expired = [key for key, row in rows.items() if row["at"] < now - TTL]
            if not expired:
                continue
            kept = {k:v for k,v in rows.items() if k not in expired}
            if kept:
                if await site.put(client, "live/matchChats/" + room, kept):
                    self.rooms[room] = kept
            else:
                await site.delete(client, "live/matchChats/" + room)
                del self.rooms[room]

    async def receive(self, site, client, query):
        data = dict(parse_qsl(query, max_num_fields=4))
        room, token = data.get("chat",""), data.get("state","")
        key = data.get("key","")
        body = " ".join(data.get("text","").split())
        if not (re.fullmatch("[0-9a-f]{24}", room) and re.fullmatch("[0-9a-f]{64}", token)
                and re.fullmatch("[0-9a-f]{20}", key) and 0 < len(body) <= 300):
            return
        now = time.time()
        state = hashlib.sha256(token.encode()).hexdigest()
        session = await site.get(client, "steamLogin/verified/" + state)
        if not session or session.get("expires",0) <= now*1000 or not session.get("steam"):
            return
        account = int(session["steam"]) - 76561197960265728
        if now - self.last.get(account,0) < 2:
            return
        if now >= self.refresh:
            feed = await site.get(client, "live/esports")
            if feed:
                self.valid = {r["room"] for r in feed["matches"] if r.get("room")}
                self.refresh = now + 60
        if room not in self.valid:
            return
        name, until = self.names.get(account, ("",0))
        if now >= until:
            res = await client.get("https://api.deadlock-api.com/v1/players/steam",
                                   params={"account_ids":account}, timeout=5)
            res.raise_for_status()
            name = next((p.get("personaname") for p in res.json() if p["account_id"] == account), None)
            if not name:
                return
            self.names[account] = name[:64], now+900
        rows = self.rooms.get(room,{})
        if key in rows:
            return
        self.last[account] = now
        rows = dict(sorted(rows.items(), key=lambda p:p[1]["at"])[-MAX_MESSAGES+1:])
        rows[key] = {"at":int(now), "name":name[:64], "player":account, "text":body}
        path = "live/matchChats/" + room
        if len(rows) == MAX_MESSAGES:
            ok = await site.put(client, path, rows)
        else:
            ok = await site.put(client, path+"/"+key, rows[key])
        if ok:
            self.rooms[room] = rows
