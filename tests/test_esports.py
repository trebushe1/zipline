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
