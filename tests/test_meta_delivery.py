import asyncio
import time
import unittest
from unittest.mock import AsyncMock, patch

import httpx

from backend import meta, realtime


class Delivery(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.keys = set()

        async def firebase(req):
            key = req.url.path
            if req.method == "DELETE":
                self.keys.remove(key)
            elif "if-match" in req.headers:
                self.assertEqual(req.headers["if-match"], "null_etag")
                if key in self.keys:
                    return httpx.Response(412)
                self.keys.add(key)
            return httpx.Response(200)

        self.client = httpx.AsyncClient(transport=httpx.MockTransport(firebase))
        self.addAsyncCleanup(self.client.aclose)
        for obj, attr, value in [
            (realtime.config, "FIREBASE_DB_URL", "https://example.invalid"),
            (meta.telegram, "enabled", lambda: True),
            (meta, "patch_post", lambda _: "patch"),
            (meta, "weekly_post", lambda _: "week"),
            (meta.time, "gmtime", lambda: time.struct_time((2024,1,1,16,0,0,0,1,0))),
        ]:
            self.enterContext(patch.object(obj, attr, value))
        self.send = self.enterContext(patch.object(meta.telegram, "send", return_value=True))

    async def run_worker(self, build):
        site = realtime.Realtime()
        site.creds = object()
        site._token = AsyncMock(return_value="test")
        data = {"patch": {"time": (time.time()-74*3600)*1000, "build": build}}
        await meta.send_drafts(self.client, data, site)

    async def test_parallel_and_restart(self):
        await asyncio.gather(self.run_worker(6941), self.run_worker("6941"))
        await self.run_worker(6941)
        self.assertEqual(self.send.await_count, 2)  # one weekly, one patch
        await self.run_worker(6942)
        self.assertEqual(self.send.await_count, 3)

    async def test_screenshot_already_sent(self):
        await self.run_worker(6940)
        self.send.assert_awaited_once_with(self.client, "week")

    async def test_timeout_keeps_reservation(self):
        self.send.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            await self.run_worker(6941)
        self.send.side_effect = None
        await self.run_worker(6941)
        self.assertEqual([call.args[1] for call in self.send.await_args_list], ["patch","week"])
