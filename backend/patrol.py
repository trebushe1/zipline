"""Steam-owned patrol clock. A short lease covers navigation, not offline farming."""
import hashlib
import re
import secrets
import time
from .reward_stack import grant_item, choice_tiers

PRICE = 500
LEASE = 45000


def enemy(number, seed):
    if number % 10 == 0:
        return 'boss'
    return 'gold' if (number + seed) % 47 == 0 else 'street'


def pay(s, elapsed, draw):
    # Credit elapsed milliseconds exactly once, independent of room count.
    rate = 90 + min(10, s.get('record', 0))
    amount, s['fraction'] = divmod(s.get('fraction', 0)+elapsed*rate, 900000)
    cases, s['souls'] = divmod(s['souls']+amount, PRICE)
    s['cases'] += cases
    # Expected waiting time, not a deadline or a cooldown. One roll per
    # 12 active seconds even when equipment or tabs change mid-room.
    checks, s['chanceTime'] = divmod(s.get('chanceTime', 0)+elapsed, 12000)
    for _ in range(checks):
        if draw(450-25*min(10,s.get('record',0))) == 0:
            s['cases'] += 1
            s['drop'] = s['kills']
            s['bonuses'] = s.get('bonuses',0)+1


def loot_grade(kind, luck, draw):
    # One mutually exclusive roll. Base weights are in hundredths of a percent.
    factor = {'boss':3,'gold':4}.get(kind,1)*(100+min(50,luck))
    roll = draw(1000000)
    for grade, weight in enumerate((150,40,9,1)):
        roll -= weight*factor
        if roll < 0:
            return grade
    return None


SALVAGE = (10,25,50,80)


def stash(s, item):
    bag=s.get('bag',[])
    if len(bag)<12:
        s['bag']=[*bag,item]


def salvage(s, serial):
    if any(i['id']==serial for i in s.get('gear',{}).values()):
        return False
    bag=s.get('bag',[])
    matches=[i for i in bag if i['id']==serial]
    if len(matches)!=1:
        return False
    item=matches[0]
    s['bag']=[i for i in bag if i['id']!=serial]
    cases,s['souls']=divmod(s['souls']+SALVAGE[item['rarity']],PRICE)
    s['cases']+=cases
    s['salvaged']=serial
    return True


def victory(s, draw):
    s['kills'] += 1
    if not s.get('farm'):
        s['rooms'] += 1
    floor = (s['rooms']-1)//10+1
    kind = 'training' if s.get('farm') else enemy(s['rooms'], s['seed'])
    rarity = loot_grade(kind,s.get('luck',0),draw)
    if rarity is not None:
        slot = 's'+str(draw(4))
        item = dict(id=s['kills'], slot=slot, rarity=rarity, stat=draw(4),
                    value=(2+min(floor,40)+draw(4))*(rarity+1))
        stash(s,item)
    if kind == 'boss':
        s.pop('health',None)
        s['drainFraction']=0
        s['record'] = max(s.get('record',0), floor)
        s['choice'] = s['kills']
        s['buff'] = 0
        s['risk'] = False


def fight(s, boost):
    gear=s.get('gear',{})
    level=sum(i['value'] for i in gear.values())
    room=max(1,s['rooms']+(0 if s.get('farm') else 1))
    boss=s['next']=='boss'
    maximum=100+level//2+gear.get('s1',{}).get('value',0)
    hp=min(maximum,s.get('health',maximum))
    drain=min(30,5+gear['s3']['value']) if 's3' in gear else 0
    attack=24+level//3+boost//2
    foe=60+4*room+(18 if boss else 0)
    damage=19+room//2+(4 if boss else 0)
    if s.get('risk'):
        damage+=3
    if s.get('farm'):
        # The previous room is a safe training encounter, never another boss reward.
        foe=min(foe,attack*4)
        damage=min(damage,max(1,maximum//30))
    remaining=foe
    health=[hp]
    fraction=s.get('drainFraction',0)
    while remaining>0 and hp>0:
        dealt=min(attack,remaining)
        remaining-=dealt
        heal,fraction=divmod(fraction+dealt*drain,100)
        hp=min(maximum,hp+heal)
        if hp==maximum:
            fraction=0
        health.append(hp)
        if remaining:
            hp=max(0,hp-damage)
            health.append(hp)
    return dict(hp=health[0],maximum=maximum,attack=attack,foe=foe,damage=damage,
                turns=len(health)//2,won=not remaining,drain=drain,
                health=health,fraction=fraction)


def finish(s,draw):
    battle=s['fight']
    if not battle['won']:
        s.pop('health',None)
        s['drainFraction']=0
        s['deaths']=s.get('deaths',0)+1
        s['farm']=3
        return
    s['health']=battle['health'][-1]
    s['drainFraction']=battle['fraction']
    training=s.get('farm',0)
    victory(s,draw)
    if training:
        s['farm']=training-1
        if s.get('auto',True):
            for item in list(s.get('bag',[])):
                old=s.get('gear',{}).get(item['slot'])
                if not old or item['value']>old['value']:
                    manage(s,'equip',item['id'])


def pace(s):
    stats = [0]*4
    for item in s.get('gear',{}).values():
        stats[item['stat']] += item['value']
    floor = s['rooms']//10
    s['next'] = 'training' if s.get('farm') else enemy(s['rooms']+1, s['seed'])
    boss = s['next']=='boss'
    s['luck'] = min(50,stats[3]+(15 if s.get('risk') else 0)+(10 if s.get('buff')==2 else 0))
    boost = (stats[0]+stats[1]*(2 if boss else 1)+stats[2]+s.get('prestige',0)*5)
    boost += (15,45 if boss else 0,0)[s['buff']] if 'buff' in s else 0
    s['fight']=fight(s,boost)
    s['health']=s['fight']['hp']
    if s.get('farm'):
        return 8000
    base = 12000
    difficulty = 100 + 4*floor + (35 if boss else 0) + (15 if s.get('risk') else 0)
    return max(5000,min(25000,base*difficulty//(100+boost)))


def manage(s, action, serial):
    if action=='salvageall':
        bag=s.get('bag',[])
        ids=[item['id'] for item in bag]
        if not ids or len(set(ids))!=len(ids) or serial!='.'.join(map(str,ids)):
            return False
        if any(item['id'] in ids for item in s.get('gear',{}).values()):
            return False
        total=sum(SALVAGE[item['rarity']] for item in bag)
        cases,s['souls']=divmod(s['souls']+total,PRICE)
        s['cases']+=cases
        s['bag']=[]
        s['lastBatch']=serial
        return True
    if action=='salvage':
        return salvage(s,serial)
    if action in ('manual','auto'):
        s['auto']=action=='auto'
    elif action=='equip':
        bag=s.get('bag',[])
        item=next((x for x in bag if x['id']==serial),None)
        if not item:
            return False
        gear=dict(s.get('gear',{}))
        slot=item['slot']
        s['bag']=[x for x in bag if x!=item]+([gear[slot]] if slot in gear else [])
        gear[slot]=item
        s['gear']=gear
    elif action in ('speed','slayer','luck','safe','risk'):
        if not serial or serial!=s.get('choice'):
            return False
        if action in ('safe','risk'):
            s['risk']=action=='risk'
        else:
            s['buff']=('speed','slayer','luck').index(action)
    elif action=='reset':
        if s['rooms']<50 or serial!=s.get('choice'):
            return False
        s['prestige']=s.get('prestige',0)+s['rooms']//50
        s.update(rooms=0,progress=0,risk=False,farm=0)
        s.pop('health',None)
        s['drainFraction']=0
        s.pop('choice',None)
        s.pop('buff',None)
    return True


def advance(row, action, serial, now, roll, draw=secrets.randbelow, *, choice=None, catalog=()):
    if not row:
        return row
    state = dict(row.get('patrol', {}))
    if action == 'open':
        if serial != state.get('opened', 0) or not state.get('cases', 0):
            return row
        allowed = choice_tiers(serial)
        if allowed:
            if not choice or not any(choice in tier for i,tier in enumerate(catalog,1) if i in allowed):
                return row
            item = choice
        elif choice is not None:
            return row
        else:
            item = roll()
        try:
            row = grant_item(row, item, secrets.token_hex(16), now)
        except ValueError:
            return row
        state.update(cases=state['cases']-1, opened=serial+1, prize=item)
    else:
        if action not in ('start','stop') and not state:
            return row
        if action == 'tick' and not state.get('active'):
            return row
        if not state:
            state.update(kills=0, souls=0, cases=0, opened=0, progress=0, seed=draw(47))
        state.setdefault('rooms',0)
        elapsed = max(0, now-state.get('at',now)) if state.get('active') else 0
        remaining = elapsed if elapsed <= LEASE else 0
        # Lock an encounter once underway, so swapping gear cannot rewrite earlier hits.
        ongoing = state['progress'] and 'health' in state.get('fight',{})
        period = state['period'] if ongoing else pace(state)
        state['progress'] = state['progress'] * period // state.get('period',12000)
        while remaining:
            step = min(remaining, period-state['progress'])
            pay(state, step, draw)
            remaining -= step
            state['progress'] += step
            if state['progress'] >= period:
                state['progress'] = 0
                finish(state, draw)
                period = pace(state)
        if not manage(state,action,serial):
            return row
        new_period = period if state['progress'] else pace(state)
        state['progress'] = state['progress'] * new_period // period
        active = action=='start' or (action!='stop' and state.get('active',False))
        state.update(at=now, active=active, period=new_period)
    return dict(row, patrol=state)


async def receive(site, client, query, update, roll, catalog=()):
    m = re.fullmatch(r'state=([a-f0-9]{64})&patrol=(start|tick|stop|open|equip|speed|slayer|luck|safe|risk|reset|auto|manual|salvage|salvageall)&serial=([0-9]{1,12}(?:[.][0-9]{1,12}){0,11})(?:&choice=([a-z0-9_]{1,100}))?',query)
    if not m or (m[4] and m[2]!='open') or (m[2]!="salvageall" and "." in m[3]):
        return
    key = hashlib.sha256(m[1].encode()).hexdigest()
    session = await site.get(client, 'steamLogin/verified/'+key)
    if not session or session.get('expires',0) <= time.time()*1000:
        return
    account = int(session['steam'])-76561197960265728
    if not 0 < account < 2**32:
        return
    await update(site, client, account, lambda row: advance(
        row, m[2], m[3] if m[2]=="salvageall" else int(m[3]), int(time.time()*1000), roll, choice=m[4], catalog=catalog))
