import unittest
from backend.esports import Ticker, stream


class Matches(unittest.TestCase):
    def test_sections_and_stream(self):
        parser = Ticker()
        for section in ("upcoming", "recent"):
            parser.feed(f"""<div data-match-ticker-type="{section}">
              <div class="match-ticker-card" data-match-timestamp="123456">
              <div class="match-ticker-card&#95;&#95;opponent"><span class="team-name">A</span>
              <div class="match-ticker-card__opponent-score">0</div></div>
              <div class="match-ticker-card__opponent"><span class="team-name">B</span>
              <div class="match-ticker-card__opponent-score">1</div></div>
              <div class="match-ticker-card-tournament-name">Cup</div>
              <div class="match-info-links"><a href="/deadlock/Special:Stream/twitch/test">
              <span class="match-button-cta-text">Watch now</span></a></div></div></div>""")
        self.assertEqual([m["status"] for m in parser.matches], ["live","done"])
        self.assertEqual(parser.matches[0]["scores"], ["0","1"])
        self.assertEqual(parser.matches[0]["links"], ["https://www.twitch.tv/test"])
        self.assertIsNone(stream("https://twitch.tv.invalid/test"))


class Chat(unittest.IsolatedAsyncioTestCase):
    async def test_author_and_expiry(self):
        import time
        from unittest.mock import AsyncMock, Mock
        from urllib.parse import urlencode
        from backend.match_chat import MatchChat
        site, client = AsyncMock(), AsyncMock()
        room, key = "a"*24, "c"*20
        chat = MatchChat()
        query = urlencode(dict(state="b"*64,chat=room,key=key,text="Привет!"))
        site.get.return_value = None
        await chat.receive(site,client,query)
        site.put.assert_not_called()
        site.get.side_effect = [{"steam":"76561197960265730", "expires":time.time()*1000+10000},
                                {"matches":[{"room":room}]}]
        client.get.return_value = Mock()
        client.get.return_value.json.return_value = [{"account_id":2,"personaname":"Player"}]
        await chat.receive(site,client,query)
        self.assertEqual(chat.rooms[room][key]["name"],"Player")
        self.assertNotIn("state",chat.rooms[room][key])
        chat.rooms[room][key]["at"]-=181
        await chat.prune(site,client)
        site.delete.assert_awaited_once_with(client,"live/matchChats/"+room)


class Broadcast(unittest.IsolatedAsyncioTestCase):
    async def test_handoff_and_final(self):
        import httpx
        from backend.esports import verify_streams
        def respond(request):
            return httpx.Response(200,text="3 hours" if "uptime" in request.url.path else "Echo Team [1:0] Headcrabs | BO2")
        def feed():
            return dict(updated=10000,matches=[dict(room=team,teams=["Headcrabs",team],event="Cup",start=start,status=status,
                links=["https://www.twitch.tv/test"],scores=["",""]) for team,start,status in
                [("Russya555",2000,"live"),("Echo Team",9000,"next")]])
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            data=feed()
            await verify_streams(client,data,{})
            self.assertEqual([r["status"] for r in data["matches"]],["pending","live"])
            self.assertEqual(data["matches"][1]["scores"],["0","1"])
            fresh=feed()
            fresh["matches"][0].update(status="done",scores=["1","1"])
            await verify_streams(client,fresh,data)
            self.assertEqual(fresh["matches"][0]["status"],"done")
            self.assertEqual(fresh["matches"][0]["scores"],["1","1"])

    def test_rosters(self):
        from backend.live_series import match_rosters
        profiles={i:f"user{i}" for i in range(12)}
        row={"rosters":[list(profiles.values())[6:],list(profiles.values())[:6]]}
        game=dict(match_id=1,players=[dict(account_id=i,hero_id=i,team=i//6) for i in range(12)])
        match_rosters(row,[game,game],profiles,profiles)
        self.assertNotIn("map",row)
        match_rosters(row,[game],profiles,profiles)
        self.assertEqual(row["map"]["side"],"sapphire")

    def test_spectator_roster_and_conflicting_draft(self):
        from backend.broadcasts import identify
        sides=[[dict(nick=f"player{n}",hero=n) for n in range(k,k+6)] for k in (0,6)]
        names={n:f"hero{n}" for n in range(12)}
        row=dict(rosters=[[p["nick"] for p in side] for side in sides[::-1]])
        self.assertEqual(identify(row,sides,names)[0],1)
        row["map"]={"picks":[["hero2"],[]]}
        self.assertIsNone(identify(row,sides,names))
        self.assertIsNone(identify({},sides,names))
