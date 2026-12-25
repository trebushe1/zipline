"""Poll the client version and Steam app metadata independently of the patch worker."""
import asyncio
import json
import logging
import os
import subprocess
import time

import httpx

from . import config, telegram

log = logging.getLogger("zipline.steam_watch")
INFO_URL = "https://api.steamcmd.net/v1/info/1422450"
VERSION_URL = "https://api.steampowered.com/IGCVersion_1422450/GetClientVersion/v1"
LOCAL = os.environ.get("PATCH_PIPELINE") == "local"
ANNOUNCED = config.ROOT / "data" / "announced_version"
CHECKPOINT = "steamWatch/announced"


async def poll(client, url, interval, parse, receive):
    delay = interval
    while True:
        started = time.monotonic()
        try:
            resp = await client.get(url, timeout=5)
            resp.raise_for_status()
            value = int(parse(resp.json()))
            if value <= 0:
                raise ValueError("invalid version")
            receive(value)
            delay = interval
        except Exception as exc:
            delay = min(60, delay * 2)
            if isinstance(exc, httpx.HTTPStatusError):
                header = exc.response.headers.get("Retry-After", "")
                if header.isdigit():
                    delay = max(delay, int(header))
            log.warning("poll %s: %s, retry in %ss", url, type(exc).__name__, delay)
        await asyncio.sleep(max(0.1, delay - (time.monotonic() - started)))


def start_patch_pipeline():
    if not LOCAL and os.environ.get("PUBLISH") != "1":
        return
    cmd = ["scripts/patch_pipeline.sh"] if LOCAL else ["gh", "workflow", "run", "patches.yml", "--ref", "main"]
    subprocess.run(cmd, cwd=config.ROOT, check=True, timeout=5400 if LOCAL else 15)


async def retry(action, name):
    delay = 2
    while True:
        try:
            await action()
            return
        except Exception as exc:
            log.warning("%s failed (%s), retry in %ds", name, type(exc).__name__, delay)
            await asyncio.sleep(delay)
            delay = min(60, delay * 2)


class Watch:
    def __init__(self, client, live, previous):
        self.client, self.live = client, live
        self.version = previous
        self.change = None
        self.trigger = asyncio.Event()
        self.outbox = asyncio.Queue()
        self.notices = asyncio.Queue()
        self.persist = asyncio.Event()
        self.sent = previous

    def app(self, value):
        if self.change is not None and value > self.change:
            self.trigger.set()
        self.change = max(self.change or 0, value)

    def update(self, value):
        if value <= self.version:
            return
        previous, self.version = self.version, value
        self.trigger.set()
        self.outbox.put_nowait((previous, value))
        if previous:
            self.notices.put_nowait((value, int(time.time() * 1000)))
        log.info("client version %s -> %s", previous, value)

    async def dispatch(self):
        while True:
            await self.trigger.wait()
            self.trigger.clear()
            await retry(lambda: asyncio.to_thread(start_patch_pipeline), "patch dispatch")
            # A second signal during dispatch might describe a newer build.
            await asyncio.sleep(2)

    async def alerts(self):
        while True:
            old, new = await self.outbox.get()
            async def send():
                if not await telegram.send(self.client, (
                    f"⚡ <b>Вышла новая версия Deadlock — {new}</b> (была {old}).\n"
                    f'Разбираю файлы игры. <a href="{config.SITE_URL}changes.html">Изменения на сайте</a>')):
                    raise RuntimeError("Telegram refused delivery")
            if old and telegram.enabled():
                await retry(send, "Telegram")
            ANNOUNCED.parent.mkdir(parents=True, exist_ok=True)
            ANNOUNCED.write_text(str(new))
            self.sent = new
            self.persist.set()
            self.outbox.task_done()

    async def save(self):
        while True:
            await self.persist.wait()
            self.persist.clear()
            if self.live and self.live.enabled:
                if not await self.live.put(self.client, CHECKPOINT, self.sent):
                    self.persist.set()
                    await asyncio.sleep(10)

    async def publish(self):
        while True:
            version, at = await self.notices.get()
            if self.live and self.live.enabled:
                await self.live.put(self.client, "live/patches/detected", {"version": version, "at": at})
            self.notices.task_done()


async def run(client, deadline, live=None):
    try:
        local = int(ANNOUNCED.read_text())
    except (OSError, ValueError):
        local = 0
    saved = await live.get(client, CHECKPOINT) if live and live.enabled else None
    # The first installation establishes a baseline without sending an old release.
    watch = Watch(client, live, max(local, saved if type(saved) is int else 0))
    if LOCAL:
        watch.trigger.set()
    loops = [poll(client, VERSION_URL, 3, lambda j: j["result"]["active_version"], watch.update),
             poll(client, INFO_URL, 10, lambda j: j["data"]["1422450"]["_change_number"], watch.app),
             watch.dispatch(), watch.alerts(), watch.publish(), watch.save()]
    if LOCAL:
        async def fallback():
            while True:
                await asyncio.sleep(1800)
                watch.trigger.set()
        loops.append(fallback())
    tasks = [asyncio.create_task(loop) for loop in loops]
    try:
        done, _ = await asyncio.wait(tasks, timeout=max(0, deadline - time.time()),
                                     return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
