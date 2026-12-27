"""Steam-owned patrol clock. A short lease covers navigation, not offline farming."""
import hashlib
import re
import secrets
import time
from .reward_stack import stacks, grant_item

PRICE = 200
LEASE = 45000


def enemy(number, seed):
    if number % 20 == 0:
        return 'boss'
    return 'gold' if (number + seed) % 47 == 0 else 'street'


def advance(row, action, serial, now, tiers, roll, draw=secrets.randbelow):
    if not row:
        return row
    state = dict(row.get('patrol', {}))
    if action == 'open':
        if serial != state.get('opened', 0) or not state.get('cases', 0):
            return row
        item = roll()
        try:
            row = grant_item(row, item, secrets.token_hex(16), now)
        except ValueError:
            return row
        state.update(cases=state['cases']-1, opened=serial+1, prize=item)
    else:
        if action == 'tick' and not state.get('active'):
            return row
        if not state:
            state.update(kills=0, souls=0, cases=0, opened=0, progress=0, seed=draw(47))
        elapsed = max(0, now-state.get('at',now)) if state.get('active') else 0
        # A long absence earns nothing during the gap.
        total = state['progress'] + (elapsed if elapsed <= LEASE else 0)
        count, state['progress'] = divmod(total, state.get('period',12000))
        for _ in range(count):
            state['kills'] += 1
            kind = enemy(state['kills'], state['seed'])
            state['souls'] += {'boss':4,'gold':6,'street':1}[kind]
            if draw(10000) < {'boss':80,'gold':100,'street':5}[kind]:
                state['cases'] += 1
                state['drop'] = state['kills']
        cases, state['souls'] = divmod(state['souls'], PRICE)
        state['cases'] += cases
        power = sum((10,15,22,32)[tiers[x['item']]] * (5+min(5,x.get('copies',1).bit_length()-1))//5
                    for x in stacks(row) if 40 <= x.get('slot',0) < 52 and x['item'] in tiers)
        period = 12000 - min(2000, power*5)
        state['progress'] = state['progress'] * period // state.get('period',12000)
        state.update(at=now, active=action!='stop', period=period)
        state['next'] = enemy(state['kills']+1, state['seed'])
    return dict(row, patrol=state)


async def receive(site, client, query, update, catalog, roll):
    m = re.fullmatch(r'state=([a-f0-9]{64})&patrol=(start|tick|stop|open)&serial=([0-9]{1,12})',query)
    if not m:
        return
    key = hashlib.sha256(m[1].encode()).hexdigest()
    session = await site.get(client, 'steamLogin/verified/'+key)
    if not session or session.get('expires',0) <= time.time()*1000:
        return
    account = int(session['steam'])-76561197960265728
    if not 0 < account < 2**32:
        return
    tiers = {item:t for t,group in enumerate(catalog) for item in group}
    await update(site, client, account, lambda row: advance(
        row, m[2], int(m[3]), int(time.time()*1000), tiers, roll))
