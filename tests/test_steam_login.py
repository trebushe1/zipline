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

    async def test_moves_require_browser_proof_and_use_session_owner(self):
        from unittest.mock import AsyncMock
        site = AsyncMock()
        async def lookup(client, path):
            if path == "steamLogin/verified/" + login.hashlib.sha256(self.state.encode()).hexdigest():
                return {"steam":self.steam, "expires":login.time.time()*1000+10000}
        site.get.side_effect = lookup
        from unittest.mock import patch
        query = urlencode(dict(state=self.state, equip="b"*32, slot=51))
        with patch.object(login, "update_inventory", new_callable=AsyncMock) as update:
            for bad in (query+"&owner=1", query.replace(self.state, "c"*64), query.replace("slot=51","slot=212")):
                await login.move_reward(site, None, bad)
            update.assert_not_awaited()
            await login.move_reward(site, None, query)
            update.assert_awaited_once()
            self.assertEqual(update.await_args.args[2], 86745912)
            apply = update.await_args.args[3]
            row = {"item":"upgrade_long_range","claim":"b"*32}
            self.assertEqual(apply(row)["slot"],51)
            self.assertEqual(apply(dict(row, claim="c"*32)),dict(row, claim="c"*32))

    def test_inventory(self):
        from backend.reward_stack import grant_item, move_stack, stacks
        row = None
        for i, item in enumerate(login.CASE_TIERS[0][:13]):
            row = grant_item(row, item, f"{i:032x}", 0)
            if i<12:
                row = move_stack(row, f"{i:032x}", 40+i)
        self.assertEqual([x.get("slot",0) for x in stacks(row)], [*range(40,52),0])
        row = grant_item(row,login.CASE_TIERS[0][1],"a"*32,1)
        self.assertEqual(grant_item(row,login.CASE_TIERS[0][1],"a"*32,2),row)
        self.assertEqual(stacks(row)[1]["copies"],2)
        swapped = stacks(move_stack(row, f"{1:032x}", 0))
        self.assertEqual((swapped[1]["slot"],swapped[-1]["slot"]),(0,41))

    async def test_grant_retries_after_concurrent_move(self):
        import json
        from unittest.mock import AsyncMock, patch
        site = AsyncMock()
        site._token.return_value = "test"
        row = dict(item="upgrade_long_range", claim="1"*32, slot=0)
        writes = []

        def database(req):
            if req.method == "GET":
                return httpx.Response(200, json=row, headers={"etag":str(len(writes))})
            self.assertEqual(req.headers["if-match"], str(len(writes)))
            writes.append(json.loads(req.content))
            if len(writes)==1:
                row["slot"] = 51
                return httpx.Response(412)
            return httpx.Response(200)
        with patch.object(login.config, "FIREBASE_DB_URL", "https://example.test"):
            async with httpx.AsyncClient(transport=httpx.MockTransport(database)) as client:
                await login.grant_extra(site, client, 123, "upgrade_clip_size", "2"*32)
        self.assertEqual(writes[-1]["slot"],51)
        self.assertEqual(writes[-1]["extras"]["upgrade_clip_size"]["slot"],0)
