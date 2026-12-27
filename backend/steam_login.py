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

from . import config, duels, patrol
from .reward_stack import grant_item, move_stack, SLOT_LIMIT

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


STEAM_BASE = 76561197960265728


async def friends(site, client, query):
    """Private graph. One collector serializes actions, one patch writes both sides."""
    m = re.fullmatch(r"state=([0-9a-f]{64})&friend=(send|accept|decline|cancel|remove)&target=([1-9][0-9]{0,9})&revision=([0-9a-f]{16})", query)
    if not m:
        return
    key = hashlib.sha256(m[1].encode()).hexdigest()
    sessions = await site.get(client, "steamLogin/verified") or {}
    session = sessions.get(key)
    now = int(time.time()*1000)
    if not session or session.get("expires", 0) <= now:
        return
    me, other = int(session["steam"]) - STEAM_BASE, int(m[3])
    if not (0 < me < 2**32 and 0 < other < 2**32 and me != other):
        return
    a, b = f"u{me}", f"u{other}"
    mine = await site.get(client, "steamLogin/links/" + a) or {}
    theirs = await site.get(client, "steamLogin/links/" + b) or {}
    before, after = {
        "send": (None, "out"), "accept": ("in", "friend"),
        "decline": ("in", None), "cancel": ("out", None), "remove": ("friend", None)
    }[m[2]]
    inverse = {None: None, "out": "in", "in": "out", "friend": "friend"}
    error = ""
    if mine.get(b) != before or theirs.get(a) != inverse[before]:
        error = "changed"
    elif m[2] == "send" and (len(mine) >= 300 or len(theirs) >= 300 or
                             list(mine.values()).count("out") >= 30 or
                             now - session.get("lastInvite", 0) < 5000):
        error = "limit"
    updates = {f"verified/{key}/answer": {"revision": m[4], "error": error}}
    if not error:
        updates[f"links/{a}/{b}"] = after
        updates[f"links/{b}/{a}"] = inverse[after]
        if m[2] == "send":
            updates[f"verified/{key}/lastInvite"] = now
        for token, info in sessions.items():
            steam = info.get("steam")
            if steam == str(me + STEAM_BASE):
                updates[f"verified/{token}/friends/{b}"] = after
            elif steam == str(other + STEAM_BASE):
                updates[f"verified/{token}/friends/{a}"] = inverse[after]
    updates = {"steamLogin/" + path: value for path, value in updates.items()}
    if not error and m[2] in ("accept", "remove"):
        visible = True if after == "friend" else None
        updates[f"live/friends/{a}/{b}"] = visible
        updates[f"live/friends/{b}/{a}"] = visible
    response = await client.patch(config.FIREBASE_DB_URL + "/.json",
        headers={"Authorization": f"Bearer {await site._token()}"}, json=updates, timeout=10)
    response.raise_for_status()


# Standard shop, build 6965. Seasonal items share prices with normal upgrades.
CASE_TIERS = (
    "upgrade_close_range upgrade_clip_size upgrade_headshot_booster upgrade_high_velocity_mag upgrade_non_player_bonus upgrade_rapid_rounds upgrade_medic_bullets upgrade_health upgrade_endurance upgrade_improved_stamina upgrade_grit upgrade_health_stimpak upgrade_lifestrike_gauntlets upgrade_melee_rebuttal upgrade_sprint_booster upgrade_extra_charge upgrade_improved_spirit upgrade_goose_egg upgrade_magic_burst upgrade_magic_reach upgrade_mystic_regeneration upgrade_withering_whip upgrade_acolytes_glove".split(),
    "upgrade_active_reload upgrade_fleetfoot_boots upgrade_intensifying_clip upgrade_kinetic_sash upgrade_long_range upgrade_melee_charge upgrade_crackshot upgrade_pristine_emblem upgrade_rechargingbullets upgrade_slowing_bullets upgrade_tech_defense_shredders upgrade_split_shot upgrade_weapon_backstabber upgrade_blitz_bullets upgrade_titan_round upgrade_headshot_booster2 upgrade_regenerating_bullet_shield upgrade_vampire upgrade_debuff_reducer upgrade_magic_shield upgrade_cardio_calibrator upgrade_guardian_ward upgrade_healbane upgrade_healing_booster upgrade_vex_barrier upgrade_restorative_locket upgrade_return_fire upgrade_health_stealing_magic upgrade_spirit_bubble upgrade_trophy_collector upgrade_weapon_shielding upgrade_arcane_surge upgrade_bullet_resist_shredder upgrade_cold_front upgrade_magic_tempo upgrade_arcane_extension upgrade_soaring_spirit upgrade_magic_slow upgrade_magic_vulnerability upgrade_quick_silver upgrade_containment upgrade_spirit_sap upgrade_suppressor".split(),
    "upgrade_thermal_detonator upgrade_bulletshredimbue upgrade_berserker upgrade_blood_tribute upgrade_burst_fire upgrade_non_player_bonus_sacrifice upgrade_reinforcing_casings upgrade_express_shot upgrade_headhunter upgrade_dps_aura upgrade_hollow_point_rounds upgrade_bullet_armor_reduction_aura upgrade_close_quarter_combat upgrade_cloaking_device_active upgrade_sharpshooter upgrade_spellslinger_headshots upgrade_chain_lightning upgrade_toxic_bullets upgrade_weighted_shots upgrade_improved_bullet_armor upgrade_counterspell upgrade_reduce_debuff_duration upgrade_chonky upgrade_fury_trance upgrade_health_nova upgrade_boxing_glove upgrade_rocket_booster upgrade_metal_skin upgrade_rescue_beam upgrade_tech_purge upgrade_superior_stamina upgrade_static_sweater upgrade_veil_walker upgrade_warp_stone upgrade_rupture upgrade_greater_withering_whip upgrade_tech_range upgrade_target_stun upgrade_resonant_healing upgrade_rapid_recharge upgrade_targeted_silence upgrade_spirit_snatch upgrade_cooldown_reduction upgrade_imbued_duration_extender upgrade_magic_storm upgrade_magic_shock upgrade_tech_damage_pulse".split(),
    "upgrade_aprounds upgrade_capacitor upgrade_banshee_slugs upgrade_crushing_fists upgrade_fervor upgrade_glass_cannon upgrade_critshot upgrade_ricochet upgrade_proc_silence upgrade_enchanted_holsters upgrade_tech_overflow upgrade_cheat_death upgrade_colossus upgrade_divine_barrier upgrade_diviners_kevlar upgrade_healbuff upgrade_auto_cleanse upgrade_infuser upgrade_inhibitor upgrade_juggernaut upgrade_damage_recycler upgrade_phantom_strike upgrade_deflecting_armor upgrade_siphon_bullets upgrade_spellbreaker upgrade_unstoppable upgrade_surging_power upgrade_absorbing_armor upgrade_arctic_blast upgrade_boundless_spirit upgrade_glitch upgrade_ability_power_shard upgrade_escalating_exposure upgrade_self_bubble upgrade_focus_lens upgrade_ultimate_burst upgrade_magic_carpet upgrade_ethereal_bullets upgrade_mystic_reverb upgrade_ability_refresher upgrade_discord upgrade_spirit_burn upgrade_transcendent_cooldown upgrade_aoe_root".split(),
)


def roll_item():
    chance = secrets.randbelow(100)
    tier = 0 if chance < 70 else 1 if chance < 93 else 2 if chance < 99 else 3
    return secrets.choice(CASE_TIERS[tier])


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
    item = roll_item()
    path = f"/live/itemCases/{account}.json"
    response = await client.put(config.FIREBASE_DB_URL + path,
        headers={"Authorization": f"Bearer {await site._token()}", "if-match": "null_etag"},
        json=grant_item(None, item, fields["starter"], int(time.time()*1000)), timeout=10)
    if response.status_code != 412:
        response.raise_for_status()


async def move_reward(site, client, query):
    """40..51 equipment, remaining slots chest. Only move an issued reward."""
    match = re.fullmatch(r"state=([0-9a-f]{64})&equip=([0-9a-f]{32})&slot=([0-9]{1,3})", query)
    if not match or int(match[3]) >= SLOT_LIMIT:
        return
    digest = hashlib.sha256(match[1].encode()).hexdigest()
    session = await site.get(client, "steamLogin/verified/" + digest)
    if not session or session.get("expires", 0) <= time.time()*1000:
        return
    account = int(session["steam"]) - 76561197960265728
    if not 0 < account < 2**32:
        return
    await update_inventory(site, client, account, lambda row: move_stack(row, match[2], int(match[3])))


async def update_inventory(site, client, account, change):
    """Compare-and-set prevents concurrent grants and equipment swaps from losing items."""
    url = f"{config.FIREBASE_DB_URL}/live/itemCases/{account}.json"
    headers = {"Authorization": f"Bearer {await site._token()}"}
    for _ in range(4):
        res = await client.get(url, headers={**headers, "X-Firebase-ETag": "true"}, timeout=10)
        res.raise_for_status()
        row = res.json()
        updated = change(row)
        if updated == row:
            return
        saved = await client.put(url, headers={**headers, "if-match": res.headers["etag"]},
                                 json=updated, timeout=10)
        if saved.status_code != 412:
            saved.raise_for_status()
            return
    raise ValueError("Concurrent inventory change")


async def grant_extra(site, client, account, item, grant_id):
    """Server-only entry point for future case rewards, never exposed in the browser inbox."""
    if not 0 < account < 2**32 or not re.fullmatch("[0-9a-f]{32}", grant_id):
        raise ValueError("Invalid grant")
    if not any(item in tier for tier in CASE_TIERS):
        raise ValueError("Unknown shop item")

    def apply(row):
        if not row:
            raise ValueError("Open the starter case first")
        return grant_item(row, item, grant_id, int(time.time()*1000))

    await update_inventory(site, client, account, apply)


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
        await duels.publish_ladder(site, client, await site.get(client, "live/duels"))
        draft_check = 0
        cleanup = 0
        sweep = health = 0
        while True:
            try:
                now = int(time.time()*1000)
                if now >= health:
                    await site.put(client, "steamLogin/verified/status", {"expires": now+180000, "starter": "items-v2"})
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
                        if "&patrol=" in query:
                            await patrol.receive(site, client, query, update_inventory, roll_item, CASE_TIERS)
                            continue
                        if "&duel=" in query:
                            status=await duels.receive(site, client, query, CASE_TIERS)
                            if status in ('matched','drafted'):
                                draft_check=min(draft_check,now+20000)
                            continue
                        if "&equip=" in query:
                            await move_reward(site, client, query)
                            continue
                        if "&starter=" in query:
                            await claim_starter(site, client, query)
                            continue
                        if "&chat=" in query:
                            await chat.receive(site, client, query)
                            continue
                        if "&friend=" in query:
                            await friends(site, client, query)
                            continue
                        result = await verify(client, query)
                        if result:
                            state, steam = result
                            path = "steamLogin/verified/" + state
                            if not await site.get(client, path):
                                links = await site.get(client, f"steamLogin/links/u{int(steam)-STEAM_BASE}")
                                await site.put(client, path, {"steam": steam, "expires": now+604800000, "friends": links or {}})
                    except (KeyError, ValueError, httpx.HTTPError):
                        log.warning("Invalid Steam assertion or verification unavailable")
                    finally:
                        await remove(site, client, f"inbox/{key}")
                if now>=draft_check:
                    draft_check=await duels.expire_drafts(site,client,CASE_TIERS)
            except Exception:
                log.exception("Steam login polling failed")
            await asyncio.sleep(2)
