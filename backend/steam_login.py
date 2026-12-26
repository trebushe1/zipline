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


# Standard shop, build 6965. Seasonal items share prices with normal upgrades.
CASE_TIERS = (
    "upgrade_close_range upgrade_clip_size upgrade_headshot_booster upgrade_high_velocity_mag upgrade_non_player_bonus upgrade_rapid_rounds upgrade_medic_bullets upgrade_health upgrade_endurance upgrade_improved_stamina upgrade_grit upgrade_health_stimpak upgrade_lifestrike_gauntlets upgrade_melee_rebuttal upgrade_sprint_booster upgrade_extra_charge upgrade_improved_spirit upgrade_goose_egg upgrade_magic_burst upgrade_magic_reach upgrade_mystic_regeneration upgrade_withering_whip upgrade_acolytes_glove".split(),
    "upgrade_active_reload upgrade_fleetfoot_boots upgrade_intensifying_clip upgrade_kinetic_sash upgrade_long_range upgrade_melee_charge upgrade_crackshot upgrade_pristine_emblem upgrade_rechargingbullets upgrade_slowing_bullets upgrade_tech_defense_shredders upgrade_split_shot upgrade_weapon_backstabber upgrade_blitz_bullets upgrade_titan_round upgrade_headshot_booster2 upgrade_regenerating_bullet_shield upgrade_vampire upgrade_debuff_reducer upgrade_magic_shield upgrade_cardio_calibrator upgrade_guardian_ward upgrade_healbane upgrade_healing_booster upgrade_vex_barrier upgrade_restorative_locket upgrade_return_fire upgrade_health_stealing_magic upgrade_spirit_bubble upgrade_trophy_collector upgrade_weapon_shielding upgrade_arcane_surge upgrade_bullet_resist_shredder upgrade_cold_front upgrade_magic_tempo upgrade_arcane_extension upgrade_soaring_spirit upgrade_magic_slow upgrade_magic_vulnerability upgrade_quick_silver upgrade_containment upgrade_spirit_sap upgrade_suppressor".split(),
    "upgrade_thermal_detonator upgrade_bulletshredimbue upgrade_berserker upgrade_blood_tribute upgrade_burst_fire upgrade_non_player_bonus_sacrifice upgrade_reinforcing_casings upgrade_express_shot upgrade_headhunter upgrade_dps_aura upgrade_hollow_point_rounds upgrade_bullet_armor_reduction_aura upgrade_close_quarter_combat upgrade_cloaking_device_active upgrade_sharpshooter upgrade_spellslinger_headshots upgrade_chain_lightning upgrade_toxic_bullets upgrade_weighted_shots upgrade_improved_bullet_armor upgrade_counterspell upgrade_reduce_debuff_duration upgrade_chonky upgrade_fury_trance upgrade_health_nova upgrade_boxing_glove upgrade_rocket_booster upgrade_metal_skin upgrade_rescue_beam upgrade_tech_purge upgrade_superior_stamina upgrade_static_sweater upgrade_veil_walker upgrade_warp_stone upgrade_rupture upgrade_greater_withering_whip upgrade_tech_range upgrade_target_stun upgrade_resonant_healing upgrade_rapid_recharge upgrade_targeted_silence upgrade_spirit_snatch upgrade_cooldown_reduction upgrade_imbued_duration_extender upgrade_magic_storm upgrade_magic_shock upgrade_tech_damage_pulse".split(),
    "upgrade_aprounds upgrade_capacitor upgrade_banshee_slugs upgrade_crushing_fists upgrade_fervor upgrade_glass_cannon upgrade_critshot upgrade_ricochet upgrade_proc_silence upgrade_enchanted_holsters upgrade_tech_overflow upgrade_cheat_death upgrade_colossus upgrade_divine_barrier upgrade_diviners_kevlar upgrade_healbuff upgrade_auto_cleanse upgrade_infuser upgrade_inhibitor upgrade_juggernaut upgrade_damage_recycler upgrade_phantom_strike upgrade_deflecting_armor upgrade_siphon_bullets upgrade_spellbreaker upgrade_unstoppable upgrade_surging_power upgrade_absorbing_armor upgrade_arctic_blast upgrade_boundless_spirit upgrade_glitch upgrade_ability_power_shard upgrade_escalating_exposure upgrade_self_bubble upgrade_focus_lens upgrade_ultimate_burst upgrade_magic_carpet upgrade_ethereal_bullets upgrade_mystic_reverb upgrade_ability_refresher upgrade_discord upgrade_spirit_burn upgrade_transcendent_cooldown upgrade_aoe_root".split(),
)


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
    tier = 0 if chance < 70 else 1 if chance < 93 else 2 if chance < 99 else 3
    item = secrets.choice(CASE_TIERS[tier])
    path = f"/live/itemCases/{account}.json"
    response = await client.put(config.FIREBASE_DB_URL + path,
        headers={"Authorization": f"Bearer {await site._token()}", "if-match": "null_etag"},
        json={"item": item, "claim": fields["starter"], "at": int(time.time()*1000)}, timeout=10)
    if response.status_code != 412:
        response.raise_for_status()


async def move_reward(site, client, query):
    """0..39 chest, 40..51 equipment. Only move an issued reward."""
    match = re.fullmatch(r"state=([0-9a-f]{64})&equip=([0-9a-f]{32})&slot=([0-9]{1,2})", query)
    if not match or int(match[3]) >= 52:
        return
    digest = hashlib.sha256(match[1].encode()).hexdigest()
    session = await site.get(client, "steamLogin/verified/" + digest)
    if not session or session.get("expires", 0) <= time.time()*1000:
        return
    account = int(session["steam"]) - 76561197960265728
    if not 0 < account < 2**32:
        return
    path = f"live/itemCases/{account}"
    row = await site.get(client, path)
    if row and row.get("claim") == match[2] and row.get("item"):
        await site.put(client, path + "/slot", int(match[3]))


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
                        if "&equip=" in query:
                            await move_reward(site, client, query)
                            continue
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
