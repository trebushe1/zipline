"""Verify Steam OpenID assertions for the static profile page. No Steam passwords or API keys."""
import asyncio
import hashlib
import logging
import re
import secrets
import time
from datetime import datetime, timezone
from urllib.parse import parse_qsl

import httpx

from . import config

log = logging.getLogger("zipline.login")
ENDPOINT = "https://steamcommunity.com/openid/login"
PAGE = "https://trebushe1.github.io/zipline/profile.html"
NS = "http://specs.openid.net/auth/2.0"
# A fixed number of write-once slots bounds storage. Only the worker can read
# requests, publish results or remove entries. Results grant no write access.
RULES = {
    "inbox": {"$slot": {
        ".write": "$slot.matches(/^[a-f0-9]$/) && !data.exists() && newData.isString() && newData.val().length <= 4096 && newData.val().beginsWith('state=')"
    }},
    "verified": {"$state": {".read": "data.child('expires').val() > now || !data.exists()"}}
}


async def setup(site, client):
    url = config.FIREBASE_DB_URL + "/.settings/rules.json"
    headers = {"Authorization": f"Bearer {await site._token()}"}
    response = await client.get(url, headers=headers)
    response.raise_for_status()
    doc = response.json()
    rules = doc["rules"]
    if rules.get(".read") or rules.get(".write"):
        raise ValueError("Unexpected root permissions")
    if "steamLogin" not in rules:
        rules["steamLogin"] = RULES
        result = await client.put(url, headers=headers, json=doc)
        result.raise_for_status()
    log.info("Steam login rules ready")


async def verify(client, query):
    pairs = parse_qsl(query, max_num_fields=24)
    params = dict(pairs)
    if len(pairs) != len(params):
        return
    state = params.pop("state", "")
    if not re.fullmatch("[0-9a-f]{64}", state):
        return
    if not all(k.startswith("openid.") for k in params):
        return
    expected = {"openid.mode": "id_res", "openid.ns": NS, "openid.op_endpoint": ENDPOINT,
                "openid.return_to": PAGE + "?state=" + state}
    if not expected.items() <= params.items():
        return
    signed = set(params.get("openid.signed", "").split(","))
    if not {"op_endpoint", "claimed_id", "identity", "return_to", "response_nonce", "assoc_handle"} <= signed:
        return
    identity = params.get("openid.identity", "")
    match = re.fullmatch(r"https://steamcommunity\.com/openid/id/([0-9]{17})", identity)
    if not match or params.get("openid.claimed_id") != identity:
        return
    stamp = datetime.strptime(params["openid.response_nonce"][:20], "%Y-%m-%dT%H:%M:%SZ")
    if not -30 <= time.time() - stamp.replace(tzinfo=timezone.utc).timestamp() <= 300:
        return
    params["openid.mode"] = "check_authentication"
    response = await client.post(ENDPOINT, data=params, timeout=8)
    response.raise_for_status()
    if "is_valid:true" in response.text.splitlines():
        return state, match[1]


async def remove(site, client, path):
    response = await client.delete(f"{config.FIREBASE_DB_URL}/steamLogin/{path}.json",
                                   headers={"Authorization": f"Bearer {await site._token()}"})
    response.raise_for_status()


WINTER_HEROES = {1,2,3,4,6,7,8,10,11,12,13,15,17,18,19,20,25,27,31,35,50,52}


async def publish_collection(site, client, query):
    """Only a browser holding the preimage of a verified state can edit its own page."""
    if query.count("&") != 3:
        return
    fields = dict(parse_qsl(query, max_num_fields=4, keep_blank_values=True))
    secret = fields.get("state", "")
    if set(fields) != {"state", "awards", "skins", "revision"} or not re.fullmatch("[0-9a-f]{64}", secret):
        return
    if not re.fullmatch("[0-9a-f]{16}", fields["revision"]):
        return
    awards = set(filter(None, fields["awards"].split(",")))
    skins = {int(n) for n in fields["skins"].split(",") if n}
    if not awards <= {"globe", "small", "medium", "large"} or not skins <= WINTER_HEROES:
        return
    state = hashlib.sha256(secret.encode()).hexdigest()
    session = await site.get(client, "steamLogin/verified/" + state)
    if not session or session["expires"] <= time.time()*1000:
        return
    account = int(session["steam"]) - 76561197960265728
    if not 0 < account < 2**32:
        return
    await site.put(client, f"live/eventAwards/{account}", {
        "revision": fields["revision"], "awards": sorted(awards), "skins": sorted(skins)
    })


async def claim_starter(site, client, query):
    """One immutable roll per Steam account, including concurrent claims."""
    if not re.fullmatch(r"state=[0-9a-f]{64}&starter=[0-9a-f]{32}", query):
        return
    fields = dict(parse_qsl(query, max_num_fields=2))
    state = hashlib.sha256(fields["state"].encode()).hexdigest()
    session = await site.get(client, "steamLogin/verified/" + state)
    if not session or session.get("expires", 0) <= time.time()*1000:
        return
    account = int(session["steam"]) - 76561197960265728
    if not 0 < account < 2**32:
        return
    chance = secrets.randbelow(100)
    item = (0 if chance < 79 else 10 if chance < 99 else 20) + secrets.randbelow(10)
    path = f"/live/starterCases/{account}.json"
    response = await client.put(config.FIREBASE_DB_URL + path,
        headers={"Authorization": f"Bearer {await site._token()}", "if-match": "null_etag"},
        json={"book": item, "claim": fields["starter"], "at": int(time.time()*1000)}, timeout=10)
    if response.status_code != 412:
        response.raise_for_status()


async def run(site):
    async with httpx.AsyncClient() as client:
        try:
            await setup(site, client)
        except Exception as exc:
            log.error("Steam login setup failed: %s", exc)
            return
        from .match_chat import MatchChat
        chat = MatchChat()
        await chat.restore(site, client)
        cleanup = 0
        sweep = health = 0
        while True:
            try:
                now = int(time.time()*1000)
                if now >= health:
                    await site.put(client, "steamLogin/verified/status", {"expires": now+180000, "starter": True})
                    health = now + 60000
                if now >= sweep:
                    verified = await site.get(client, "steamLogin/verified") or {}
                    for key, row in verified.items():
                        if row["expires"] < now:
                            await remove(site, client, "verified/" + key)
                    sweep = now + 3600000
                if now >= cleanup:
                    cleanup = now + 15000
                    await chat.prune(site, client)
                inbox = await site.get(client, "steamLogin/inbox") or {}
                entries = enumerate(inbox) if isinstance(inbox, list) else inbox.items()
                for key, query in entries:
                    if not query:
                        continue
                    try:
                        if "&starter=" in query:
                            await claim_starter(site, client, query)
                            continue
                        if "&chat=" in query:
                            await chat.receive(site, client, query)
                            continue
                        if "&awards=" in query:
                            await publish_collection(site, client, query)
                            continue
                        result = await verify(client, query)
                        if result:
                            state, steam = result
                            path = "steamLogin/verified/" + state
                            if not await site.get(client, path):
                                await site.put(client, path, {"steam": steam, "expires": now+604800000})
                    except (KeyError, ValueError, httpx.HTTPError):
                        log.warning("Invalid Steam assertion or verification unavailable")
                    finally:
                        await remove(site, client, f"inbox/{key}")
            except Exception:
                log.exception("Steam login polling failed")
            await asyncio.sleep(2)
