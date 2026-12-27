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
COMBAT = (config.ROOT / "frontend/combat.js").read_text("utf8")
ENGINE = (config.ROOT / "frontend/passives.js").read_text("utf8") + "\n" + COMBAT + "\n" + (Path(__file__).resolve().parents[1] / 'frontend/power.js').read_text('utf8') + """
import {randomInt} from 'node:crypto';
import {readFileSync} from 'node:fs';
const {teams,heroes}=JSON.parse(readFileSync(0,'utf8'));
const builds=teams.map(team=>
  team.map(it=>stack(describe(it),it.copies)));
const {left,right,percent}=matchup(...builds);
const stats=({total,bonus,penalty,links})=>({total,bonus,penalty,links});
console.log(JSON.stringify({...simulate(percent,()=>randomInt(2**32)/2**32,heroes),stats:[stats(left),stats(right)],odds:Math.round(percent*100)}));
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


async def matchup(builds, heroes=None):
    proc = await asyncio.create_subprocess_exec(
        shutil.which('node') or 'node', '--input-type=module', '-e', ENGINE, stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE, env={})
    try:
        out, _ = await asyncio.wait_for(proc.communicate(json.dumps(dict(teams=builds, heroes=heroes)).encode()), 5)
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    if proc.returncode:
        raise ValueError('Balance engine failed')
    return json.loads(out)


def rating(points, won):
    return points + STEP if won else max(points // 1000 * 1000, points - STEP)


SEARCH_TTL = 45000
MAX_GAP = 500


def searching(player, now):
    return player.get('search', {}).get('until', 0) > now


async def resolve(sender, recipient, src, dst, nonce, now, fight, *, direct, heroes=None):
    if any(now < p.get('busy', 0) for p in (sender, recipient)):
        return 'busy'
    # Only direct invitations share a rolling pair limit, in either direction.
    recent = [at for at in sender.get('pairs', {}).get(f'u{dst}', []) if at > now-86400000]
    if direct and len(recent) >= 3:
        return 'limit'
    battle = await fight(src, dst, heroes)
    winner = battle['winner']
    battle.update(arena=secrets.randbelow(3), heroes=heroes or [fighter(src, sender), fighter(dst, recipient)], id=nonce, players=[src,dst], at=now,
                  before=[], after=[])
    for i, player in enumerate((sender, recipient)):
        prev = player.get('mmr', 0)
        points = rating(prev, i == winner)
        battle['before'].append(prev)
        battle['after'].append(points)
        counter = 'wins' if i == winner else 'losses'
        pairs = {k:v for k,v in player.get('pairs', {}).items() if v and v[-1] > now-86400000}
        if direct:
            pairs[f'u{battle["players"][1-i]}'] = recent + [now]
        player[counter] = player.get(counter, 0) + 1
        player.update(mmr=points, last=battle, busy=now+max(15000, 2000+910*len(battle["hits"])), pairs=pairs)
    return 'fought'


async def matchmaking(arena, actor, action, nonce, now, fight):
    if not 0 < actor < 2**32:
        return 'invalid'
    key = f'u{actor}'
    me = arena.get(key, {})
    ticket = me.get('search', {})
    if action in ('leave', 'renew'):
        if ticket.get('id') != nonce or not searching(me, now):
            return 'closed'
        if action == 'leave':
            del me['search']
            return 'left'
    elif searching(me, now):
        return 'searching'
    elif me.get('lastTicket') == nonce:
        return 'closed'
    if me.get('busy', 0) > now:
        return 'busy'
    if me.get('out', {}).get('until', 0) > now:
        return 'pending'
    candidates = []
    for rival, player in arena.items():
        if rival == key or not re.fullmatch(r'u[1-9][0-9]*', rival) or not searching(player, now):
            continue
        if player.get('busy', 0) > now or player.get('out', {}).get('until', 0) > now:
            continue
        gap = abs(me.get('mmr', 0) - player.get('mmr', 0))
        if gap <= MAX_GAP:
            candidates.append((gap, player['search']['since'], rival))
    me['lastTicket'] = nonce
    arena[key] = me
    if not candidates:
        since = ticket['since'] if action == 'renew' else now
        me['search'] = dict(id=nonce, since=since, until=now+SEARCH_TTL)
        return 'queued'
    rival = min(candidates)[2]
    players = [int(rival[1:]), actor]
    draft = dict(id=secrets.token_hex(16), players=players, banUntil=now+20000, until=now+60000)
    for player in (arena[rival], me):
        player.pop('search', None)
        player['draft'] = draft
    return 'matched'


async def draft_action(arena, actor, hero, action, nonce, now, fight):
    key=f'u{actor}'
    draft=arena.get(key,{}).get('draft')
    if not draft or draft['id']!=nonce or actor not in draft['players']:
        return 'closed'
    a,b=draft['players']
    left,right=arena[f'u{a}'],arena[f'u{b}']
    if left.get('draft')!=draft or right.get('draft')!=draft:
        return 'closed'
    bans=dict(draft.get('bans',{}))
    picks=dict(draft.get('picks',{}))
    if len(bans)<2 and now>=draft['banUntil']:
        if action!='timeout' and now<draft['until']:
            return 'invalid'
        for uid in (a,b):
            owner=f'u{uid}'
            if owner not in bans:
                bans[owner]=secrets.choice([h for h in ROSTER
                    if h not in bans.values() and h not in picks.values()])
        if now<draft['until']:
            for player in (left,right):
                player['draft']=dict(draft,bans=bans)
            return 'drafted'
    if now < draft['until']:
        banning=now<draft['banUntil'] and len(bans)<2
        if action=='timeout':
            return 'wait'
        if hero not in ROSTER or (action=='ban')!=banning:
            return 'invalid'
        choices=bans if banning else picks
        if key in choices or hero in bans.values():
            return 'invalid'
        choices[key]=hero
        if banning and len(bans)==2:
            draft=dict(draft,until=now+40000)
        if len(picks)<2:
            for player in (left,right):
                player['draft']=dict(draft,bans=bans,picks=picks)
            return 'drafted'
    allowed=[h for h in ROSTER if h not in bans.values()]
    heroes=[picks.get(f'u{uid}') or secrets.choice(allowed) for uid in (a,b)]
    status=await resolve(left,right,a,b,nonce,now,fight,direct=False,heroes=heroes)
    if status=='fought':
        for player in (left,right):
            player.pop('draft',None)
    return status


async def transition(arena, actor, other, action, nonce, now, fight):
    if action in ('ban','pick','timeout'):
        return await draft_action(arena,actor,other,action,nonce,now,fight)
    if action=='patrolhero':
        if not 0 < actor < 2**32 or other not in ROSTER:
            return 'invalid'
        arena.setdefault(f'u{actor}',{})['patrolHero']=other
        return 'selected'
    if arena.get(f'u{actor}',{}).get('draft'):
        return 'busy'
    if action in ('join', 'leave', 'renew'):
        return await matchmaking(arena, actor, action, nonce, now, fight)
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
        if searching(me, now):
            return 'searching'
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
        if any(searching(p, now) or p.get('draft') for p in (sender, recipient)):
            return 'searching'
        result = await resolve(sender, recipient, src, dst, nonce, now, fight, direct=True)
        if result != 'fought':
            return result
    elif action == 'decline':
        sender['declined'] = nonce
    elif action != 'cancel':
        return 'invalid'
    del sender['out']
    del recipient['in'][f'u{src}']
    return {'accept':'fought', 'cancel':'cancelled', 'decline':'declined'}[action]


def standings(arena):
    """Only public scores of players with settled, rated matches."""
    return {uid: {key: player.get(key, 0) for key in ('mmr', 'wins', 'losses')}
            for uid, player in arena.items() if re.fullmatch(r'u[1-9][0-9]*', uid)
            and player.get('wins', 0) + player.get('losses', 0) > 0}


async def publish_ladder(site, client, arena):
    if arena is not None:
        await site.put(client, 'live/ladder', {'version': 1, 'players': standings(arena)})


async def receive(site, client, query, catalog):
    match = re.fullmatch(r'state=([a-f0-9]{64})&duel=(join|renew|leave|select|patrolhero|ban|pick|send|accept|decline|cancel)&other=([1-9][0-9]{0,9})&id=([a-f0-9]{32})&request=([a-f0-9]{32})', query)
    if not match:
        return
    secret, action, other, nonce, request = match.groups()
    digest = hashlib.sha256(secret.encode()).hexdigest()
    session = await site.get(client, 'steamLogin/verified/'+digest)
    if not session or session.get('expires', 0) <= time.time()*1000:
        return
    actor = int(session['steam'])-BASE
    status=await commit(site,client,catalog,actor,other,action,nonce)
    await site.put(client,'steamLogin/verified/'+digest+'/duelAnswer',
                   dict(request=request,status=status))
    return status


async def commit(site,client,catalog,actor,other,action,nonce):
    headers = {'Authorization': 'Bearer '+await site._token()}
    db = config.FIREBASE_DB_URL
    url = db+'/live/duels.json'
    tiers = {key:i for i,group in enumerate(catalog) for key in group}

    async def load(uid):
        res = await client.get(f'{db}/live/itemCases/{uid}.json', headers=headers, timeout=6)
        res.raise_for_status()
        return equipment(res.json(), tiers)

    async def fight(a,b,heroes):
        return await matchup(await asyncio.gather(load(a),load(b)),heroes)

    status = 'retry'
    for _ in range(4):
        res = await client.get(url, headers={**headers, 'X-Firebase-ETag':'true'}, timeout=8)
        res.raise_for_status()
        arena = res.json() or {}
        now = int(time.time()*1000)
        status = await transition(arena, actor, int(other), action, nonce, now, fight)
        if status not in ('sent','fought','cancelled','declined','selected','queued','left','matched','drafted'):
            break
        # Both ratings and consumption of the invitation or tickets are a single conditional commit.
        saved = await client.put(url, headers={**headers, 'if-match':res.headers['etag']},
                                 json=arena, timeout=10)
        if saved.status_code != 412:
            saved.raise_for_status()
            break
        status = 'retry'
    if status=='fought':
        await publish_ladder(site, client, arena)
    return status


async def expire_drafts(site,client,catalog):
    arena=await site.get(client,'live/duels')
    if arena is None:
        return 0
    now=int(time.time()*1000)
    deadline=now+60000
    for uid,row in arena.items():
        d=row.get('draft')
        if not d or uid!=f'u{d["players"][0]}':
            continue
        due=d['banUntil'] if len(d.get('bans',{}))<2 else d['until']
        if due<=now:
            if await commit(site,client,catalog,d['players'][0],1,'timeout',d['id'])=='retry':
                return 0
            if now<d['until']:
                deadline=min(deadline,d['until'])
        else:
            deadline=min(deadline,due)
    return deadline
