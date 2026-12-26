import unittest
from datetime import datetime, timezone
from urllib.parse import urlencode

import httpx
from backend import steam_login as login


class SteamLogin(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.steam = "76561198047011640"
        self.state = "a"*64
        identity = "https://steamcommunity.com/openid/id/" + self.steam
        self.fields = {
            "state": self.state, "openid.mode": "id_res", "openid.ns": login.NS,
            "openid.op_endpoint": login.ENDPOINT, "openid.claimed_id": identity,
            "openid.identity": identity, "openid.return_to": login.PAGE+"?state="+self.state,
            "openid.response_nonce": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZabc"),
            "openid.signed": "claimed_id,identity,return_to,response_nonce,assoc_handle,op_endpoint",
            "openid.assoc_handle": "fixture", "openid.sig":"fixture",
        }

    async def test_confirmation_required(self):
        for valid in (False, True):
            def response(req):
                self.assertEqual(str(req.url), login.ENDPOINT)
                self.assertEqual(req.method, "POST")
                self.assertIn(b"openid.mode=check_authentication", req.content)
                return httpx.Response(200, text="is_valid:"+str(valid).lower()+chr(10))
            async with httpx.AsyncClient(transport=httpx.MockTransport(response)) as client:
                self.assertEqual(await login.verify(client, urlencode(self.fields)),
                                 (self.state, self.steam) if valid else None)

    async def test_reject_mismatch_or_expired(self):
        for key in ["state", "openid.identity", "openid.return_to", "openid.op_endpoint", "openid.signed"]:
            self.assertIsNone(await login.verify(None, urlencode(self.fields | {key:"b"*64})))
        self.fields["openid.response_nonce"] = "2020-01-01T00:00:00Zabc"
        self.assertIsNone(await login.verify(None, urlencode(self.fields)))

    async def test_awards_require_browser_proof_and_use_session_owner(self):
        from unittest.mock import AsyncMock
        site = AsyncMock()
        async def lookup(client, path):
            if path == "steamLogin/verified/" + login.hashlib.sha256(self.state.encode()).hexdigest():
                return {"steam":self.steam, "expires":login.time.time()*1000+10000}
        site.get.side_effect = lookup
        query = urlencode(dict(state=self.state, awards="small,globe", skins="18,6", revision="b"*16))
        for bad in (query+"&owner=1", query.replace(self.state, "c"*64), query.replace("small","fake"), query.replace("18","999")):
            await login.publish_collection(site, None, bad)
        site.put.assert_not_awaited()
        await login.publish_collection(site, None, query)
        site.put.assert_awaited_once_with(None, "live/eventAwards/86745912",
                                          {"awards":["globe","small"],"skins":[6,18],"revision":"b"*16})
        for invalid in ("wine:6:globe,globe,-,-", "ink:6:large,-,-,-", "jade:1:small,-", "blue:1:small,-,-,-"):
            await login.publish_collection(site, None, query+"&room="+invalid)
        self.assertEqual(site.put.await_count, 1)
        await login.publish_collection(site, None, query+"&room=jade:6:small,-,-,globe")
        self.assertEqual(site.put.await_args.args[2]["room"], "jade:6:small,-,-,globe")
