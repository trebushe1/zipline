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
