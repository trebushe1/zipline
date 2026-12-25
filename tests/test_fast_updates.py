import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

from backend import steam_watch as sw, tracker


class Updates(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(sw, "ANNOUNCED", Path(tmp.name) / "mark"))
        self.enterContext(patch.object(sw.telegram, "enabled", return_value=True))
        self.live = Mock(enabled=True, put=AsyncMock(return_value=True))

    def test_baseline_and_metadata(self):
        w = sw.Watch(None, self.live, 120)
        w.update(120)
        w.update(119)
        w.app(300)
        self.assertFalse(w.trigger.is_set())
        w.app(301)
        self.assertTrue(w.trigger.is_set())
        self.assertTrue(w.outbox.empty())

    async def test_parallel(self):
        fired = asyncio.Event()
        release = asyncio.Event()
        async def send(*args):
            await release.wait()
            return True
        loop = asyncio.get_running_loop()
        with patch.object(sw.telegram, "send", side_effect=send) as telegram, patch.object(
            sw, "start_patch_pipeline", side_effect=lambda: loop.call_soon_threadsafe(fired.set)):
            w = sw.Watch(None, self.live, 100)
            tasks = [asyncio.create_task(fn()) for fn in (w.dispatch,w.alerts,w.publish,w.save)]
            try:
                w.update(101)
                w.update(101)
                await asyncio.wait_for(fired.wait(), 1)
                await asyncio.wait_for(w.notices.join(), 1)
                self.assertEqual(self.live.put.await_args.args[1], "live/patches/detected")
                self.assertFalse(sw.ANNOUNCED.exists())
                release.set()
                await asyncio.wait_for(w.outbox.join(), 1)
                self.assertEqual(sw.ANNOUNCED.read_text(), "101")
                self.assertEqual(telegram.await_count, 1)
                self.live.put.assert_any_await(None, sw.CHECKPOINT, 101)
            finally:
                for t in tasks:
                    t.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)

    async def test_retry(self):
        w = sw.Watch(None, self.live, 100)
        with patch.object(sw.telegram, "send", side_effect=[False, True]) as telegram:
            task = asyncio.create_task(w.alerts())
            w.update(101)
            await asyncio.sleep(.02)
            self.assertFalse(sw.ANNOUNCED.exists())
            await asyncio.wait_for(w.outbox.join(), 3)
            self.assertEqual(telegram.await_count, 2)
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def test_first_boot(self):
        w = sw.Watch(None, self.live, 0)
        with patch.object(sw.telegram, "send") as telegram:
            task = asyncio.create_task(w.alerts())
            w.update(100)
            await asyncio.wait_for(w.outbox.join(), 1)
            telegram.assert_not_called()
            self.assertEqual(sw.ANNOUNCED.read_text(), "100")
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    def test_previous_manifest(self):
        self.assertEqual(tracker.previous_manifest({"builds":[
            {"time":1, "manifest":"old"}, {"time":2, "depotManifest":"new"}]}), "new")
