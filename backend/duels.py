"""Steam-authenticated ranked duels. Only the live worker can write arena state."""
import asyncio
import hashlib
import json
import re
import secrets
import shutil
import time
from pathlib import Path

from . import config
from .reward_stack import stacks

TTL = 300_000
BASE = 76561197960265728
STEP = 25
ROSTER = tuple(h['id'] for h in json.loads(
    (config.ROOT / 'data/heroes/index.json').read_text('utf8'))['heroes'] if h.get('icon'))


def fighter(uid, record):
    return record.get('hero') or ROSTER[uid % len(ROSTER)]

# Execute the exact same balance module as the profile. No player data in source.
ENGINE = (Path(__file__).resolve().parents[1] / 'frontend/power.js').read_text('utf8') + """
import {readFileSync} from 'node:fs';
const builds=JSON.parse(readFileSync(0,'utf8')).map(team=>
  team.map(it=>stack(describe(it),it.copies)));
const {left,right,percent}=matchup(...builds);
const stats=({total,bonus,penalty,links})=>({total,bonus,penalty,links});
console.log(JSON.stringify({stats:[stats(left),stats(right)],odds:Math.round(percent*100)}));
"""


def equipment(row, tiers):
    result, occupied, seen = [], set(), set()
    for entry in stacks(row):
        slot = entry.get('slot', 0)
        if not 40 <= slot < 52:
            continue
        key = entry['item']
        if slot in occupied or key in seen or key not in tiers:
            raise ValueError('Invalid loadout')
        occupied.add(slot)
        seen.add(key)
        result.append(dict(key=key, name=key, tier=tiers[key], copies=entry.get('copies', 1)))
    return result


async def matchup(builds):
    proc = await asyncio.create_subprocess_exec(
        shutil.which('node') or 'node', '--input-type=module', '-e', ENGINE, stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE, env={})
    try:
        out, _ = await asyncio.wait_for(proc.communicate(json.dumps(builds).encode()), 5)
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    if proc.returncode:
        raise ValueError('Balance engine failed')
    return json.loads(out)


def rating(points, won):
    return points + STEP if won else max(points // 1000 * 1000, points - STEP)


def strikes(winner):
    """Eight exchanges followed by the decisive hit, synchronized for both viewers."""
    hp = [100, 100]
    frames = []
    for _ in range(4):
        first = secrets.randbelow(2)
        for target in (first, 1-first):
            damage = 13 + secrets.randbelow(12)
            hp[target] -= damage
            frames.append([target, damage])
    frames.append([1-winner, hp[1-winner]])
    return frames


async def transition(arena, actor, other, action, nonce, now, fight):
    if action == 'select':
        if not 0 < actor < 2**32 or other not in ROSTER:
            return 'invalid'
        arena.setdefault(f'u{actor}', {})['hero'] = other
        return 'selected'
    if not (0 < actor < 2**32 and 0 < other < 2**32) or actor == other:
        return 'invalid'
    a, b = f'u{actor}', f'u{other}'
    me, them = arena.get(a, {}), arena.get(b, {})
    if action == 'send':
        recent = me.get('pairs', {}).get(b, [])
        if sum(at > now-86400000 for at in recent) >= 3:
            return 'limit'
        if me.get('out', {}).get('until', 0) > now:
            return 'pending'
        if them.get('out', {}).get('to') == actor and them['out']['until'] > now:
            return 'incoming'
        if now < me.get('next', 0):
            return 'wait'
        active = {k:v for k,v in them.get('in', {}).items() if v['until'] > now}
        if len(active) >= 8:
            return 'full'
        invite = dict(id=nonce, until=now+TTL, to=other, sender=actor)
        me.update(out=invite, next=now+15000)
        active[a] = invite
        them['in'] = active
        arena[a], arena[b] = me, them
        return 'sent'
    sender, recipient = (me, them) if action == 'cancel' else (them, me)
    src, dst = (actor, other) if action == 'cancel' else (other, actor)
    invite = sender.get('out', {})
    if (invite.get('id') != nonce or invite.get('to') != dst or invite.get('until', 0) <= now
            or recipient.get('in', {}).get(f'u{src}') != invite):
        return 'expired'
    if action == 'accept':
        if any(now < p.get('busy', 0) for p in (sender, recipient)):
            return 'busy'
        # Rate at most three matches per pair in a rolling day, regardless of initiator.
        recent = [at for at in sender.get('pairs', {}).get(f'u{dst}', []) if at > now-86400000]
        if len(recent) >= 3:
            return 'limit'
        battle = await fight(src, dst)
        winner = 0 if secrets.randbelow(10000) < battle['odds'] else 1
        battle.update(arena=secrets.randbelow(3), heroes=[fighter(src, sender), fighter(dst, recipient)], id=nonce, players=[src,dst], winner=winner, at=now,
                      hits=strikes(winner), before=[], after=[])
        for i, player in enumerate((sender, recipient)):
            prev = player.get('mmr', 0)
            points = rating(prev, i == winner)
            battle['before'].append(prev)
            battle['after'].append(points)
            counter = 'wins' if i == winner else 'losses'
            pairs = {k:v for k,v in player.get('pairs', {}).items() if v and v[-1] > now-86400000}
            pairs[f'u{battle["players"][1-i]}'] = recent + [now]
            player[counter] = player.get(counter, 0) + 1
            player.update(mmr=points, last=battle, busy=now+15000, pairs=pairs)
    elif action == 'decline':
        sender['declined'] = nonce
    elif action != 'cancel':
        return 'invalid'
    del sender['out']
    del recipient['in'][f'u{src}']
    return {'accept':'fought', 'cancel':'cancelled', 'decline':'declined'}[action]


async def receive(site, client, query, catalog):
    match = re.fullmatch(r'state=([a-f0-9]{64})&duel=(select|send|accept|decline|cancel)&other=([1-9][0-9]{0,9})&id=([a-f0-9]{32})&request=([a-f0-9]{32})', query)
    if not match:
        return
    secret, action, other, nonce, request = match.groups()
    digest = hashlib.sha256(secret.encode()).hexdigest()
    session = await site.get(client, 'steamLogin/verified/'+digest)
    if not session or session.get('expires', 0) <= time.time()*1000:
        return
    actor = int(session['steam'])-BASE
    headers = {'Authorization': 'Bearer '+await site._token()}
    db = config.FIREBASE_DB_URL
    url = db+'/live/duels.json'
    tiers = {key:i for i,group in enumerate(catalog) for key in group}

    async def load(uid):
        res = await client.get(f'{db}/live/itemCases/{uid}.json', headers=headers, timeout=6)
        res.raise_for_status()
        return equipment(res.json(), tiers)

    async def fight(a,b):
        return await matchup(await asyncio.gather(load(a),load(b)))

    status = 'retry'
    for _ in range(4):
        res = await client.get(url, headers={**headers, 'X-Firebase-ETag':'true'}, timeout=8)
        res.raise_for_status()
        arena = res.json() or {}
        now = int(time.time()*1000)
        status = await transition(arena, actor, int(other), action, nonce, now, fight)
        if status not in ('sent','fought','cancelled','declined','selected'):
            break
        # Both ratings and consumption of the invitation are a single conditional commit.
        saved = await client.put(url, headers={**headers, 'if-match':res.headers['etag']},
                                 json=arena, timeout=10)
        if saved.status_code != 412:
            saved.raise_for_status()
            break
        status = 'retry'
    await site.put(client,'steamLogin/verified/'+digest+'/duelAnswer',
                   dict(request=request,status=status))
