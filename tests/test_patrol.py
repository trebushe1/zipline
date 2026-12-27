import unittest
from backend.patrol import advance
from backend.reward_stack import grant_item

class Patrol(unittest.TestCase):
    def setUp(self):
        self.row=grant_item(None,'a','0'*32,100)
    def step(self,action,ms,serial=0,item='b',draw=lambda n:n-1):
        self.row=advance(self.row,action,serial,ms,lambda:item,draw)
        return self.row['patrol']
    def test_clock(self):
        self.step('start',100)
        self.step('tick',12100)
        self.assertEqual(self.step('tick',12100)['kills'],1)
        self.assertEqual(self.step('tick',1000000)['kills'],1)
        self.step('stop',1001000)
        self.assertEqual(self.step('tick',1025000)['kills'],1)
        self.row['slot']=40
        self.assertEqual(self.step('start',1030000)['period'],12000)
    def test_awards(self):
        self.step('start',100)
        self.row['patrol']['souls']=300
        for i in range(1,181):
            state=self.step('tick',100+12000*i)
        self.assertEqual(state['cases'],1)
        self.assertTrue(16 <= state['souls'] <= 40)
        self.step('tick',100+12000*181,draw=lambda n:0)
        self.assertEqual(self.step('open',2200000)['cases'],1)
        self.assertEqual(self.step('open',2200001)['cases'],1)
        self.assertEqual(self.row['extras']['b']['copies'],1)
        self.assertEqual(self.step('open',2200002,1)['cases'],0)
        self.assertEqual(self.row['extras']['b']['copies'],2)
    def test_full(self):
        self.step('start',0)
        self.step('tick',12000,draw=lambda n:0)
        for i in range(1,40):
            self.row=grant_item(self.row,str(i),str(i),100)
        self.assertEqual(self.step('open',13000)['cases'],0)
        self.assertEqual(self.row['extras']['b']['slot'],52)

    def test_choice(self):
        from backend.steam_login import CASE_TIERS
        self.step('start',0)
        self.row['patrol'].update(opened=18,cases=3)
        key=CASE_TIERS[1][-1]
        def choose(serial,key=key):
            return advance(self.row,'open',serial,10,lambda:self.fail('unexpected roll'),
                           choice=key,catalog=CASE_TIERS)
        self.assertEqual(choose(18),self.row)
        self.step('open',1,18)
        for invalid in (None,'not_real',CASE_TIERS[0][0],CASE_TIERS[3][0]):
            self.assertEqual(choose(19,invalid),self.row)
        self.row=choose(19)
        self.assertEqual(self.row['patrol']['prize'],key)
        self.assertEqual(self.row['patrol']['cases'],1)
        self.assertEqual(choose(19),self.row)
        self.assertEqual(choose(20),self.row)
        self.row['patrol']['opened']=39
        self.assertEqual(choose(39)['extras'][key]['copies'],2)

    def test_bonus_rolls(self):
        for record,expected in [(0,450),(5,325),(10,200),(100,200)]:
            from backend.patrol import pay
            calls=[]
            s=dict(record=record,souls=0,cases=0,kills=0)
            for interval in [3000,9000,12000]:
                pay(s,interval,lambda n:calls.append(n) or 0)
            self.assertEqual(calls,[expected,expected])
            self.assertEqual(s['cases'],2)
            self.assertEqual(s['souls'],2)

    def test_economy_bounds(self):
        from backend.patrol import pay
        for record,period in [(0,5000000),(10,4500000),(100,4500000)]:
            s=dict(record=record,souls=0,cases=0,kills=0)
            pay(s,period-1,lambda n:1)
            self.assertEqual(s['cases'],0)
            pay(s,1,lambda n:1)
            self.assertEqual(s['cases'],1)

    def test_progression(self):
        self.row['patrol']=dict(seed=0,progress=0,rooms=0,kills=0,souls=0,cases=0,prestige=120)
        s=self.step('start',100)
        t=100
        for i in range(50):
            t+=s['period']
            s=self.step('tick',t,draw=lambda n:0 if n==1000000 else n-1)
            self.assertEqual(s['rooms'],i+1)
        self.assertEqual(s['record'],5)
        self.assertTrue(s['bag'])
        item=s['bag'][0]
        s=self.step('equip',t,item['id'])
        self.assertEqual(s['gear'][item['slot']],item)
        self.assertTrue(self.step('risk',t,50)['risk'])
        self.assertEqual(self.step('luck',t,50)['buff'],2)
        souls=s['souls']
        s=self.step('reset',t,50)
        self.assertEqual((s['rooms'],s['prestige'],s['record'],s['souls']),(0,121,5,souls))
        self.assertEqual(self.step('reset',t,50)['prestige'],121)
        self.assertEqual(s['gear'][item['slot']],item)

    def test_defeat_and_training(self):
        self.row['patrol']=dict(seed=0,progress=0,rooms=9,kills=9,souls=0,cases=0)
        s=self.step('start',0)
        t=0
        for _ in range(1):
            t+=s['period']
            s=self.step('tick',t)
        self.assertEqual((s['deaths'],s['farm'],s['rooms'],s['kills']),(1,3,9,9))
        self.assertNotIn('choice',s)
        for left in (2,1,0):
            t+=s['period']
            s=self.step('tick',t)
            self.assertEqual((s['farm'],s['rooms']),(left,9))
        self.assertNotIn('gear',s)
        self.assertFalse(s.get('bag'))
        self.assertEqual(s['next'],'boss')
        self.assertEqual(s['kills'],12)

    def test_combat_math(self):
        from backend.patrol import fight
        s=dict(rooms=9,next='boss')
        self.assertFalse(fight(s,0)['won'])
        self.assertTrue(fight(dict(s,gear={'s1':{'value':40}}),0)['won'])
        self.assertTrue(fight(s,50)['won'])

    def test_profile_equipment_has_no_effect(self):
        self.step('start',0)
        base=self.row
        full=dict(base,slot=40,copies=256)
        full['extras']={str(i):dict(item=str(i),slot=i,copies=32) for i in range(41,52)}
        for ms in range(1000,120000,1000):
            base=advance(base,'tick',0,ms,lambda:'a',lambda n:n-1)
            full=advance(full,'tick',0,ms,lambda:'a',lambda n:n-1)
            self.assertEqual(full['patrol'],base['patrol'])

    def test_legacy_encounter(self):
        s=self.step('start',0)
        s.update(period=10000,progress=5000,fight=dict(hp=345,attack=98,won=True))
        s=self.step('tick',0)
        self.assertEqual((s['progress'],s['period']),(6000,12000))
        self.assertEqual((s['fight']['hp'],s['fight']['attack']),(100,24))


class Accounts(unittest.IsolatedAsyncioTestCase):
    async def test_accounts_and_reload(self):
        import hashlib
        import json
        from backend.patrol import receive
        from unittest.mock import AsyncMock
        site=AsyncMock()
        users={hashlib.sha256((str(n)*64).encode()).hexdigest():n for n in (1,2)}
        site.get.side_effect=lambda c,k:dict(steam=str(76561197960265728+users[k.split('/')[-1]]),expires=9999999999999)
        rows={n:grant_item(None,'a',str(n)*32,100) for n in (1,2)}
        async def update(site,client,uid,change):
            rows[uid]=json.loads(json.dumps(change(rows[uid])))
        async def send(n,action,serial=0):
            await receive(site,None,'state='+str(n)*64+'&patrol='+action+'&serial='+str(serial),update,lambda:'b')
        await send(1,'start')
        rows[1]['patrol'].update(rooms=24,bag=[dict(id=22,slot='s0',value=5,stat=1)])
        await send(2,'start')
        await send(2,'equip',22)
        await send(1,'equip',22)
        await send(1,'stop')
        await send(1,'start')
        self.assertEqual(rows[1]['patrol']['gear']['s0']['id'],22)
        self.assertEqual(rows[1]['patrol']['rooms'],24)
        self.assertEqual(rows[2]['patrol']['rooms'],0)
        self.assertNotIn('gear',rows[2]['patrol'])


class Health(unittest.TestCase):
    def test_partial_health_survives_reload(self):
        import json
        row=grant_item(None,'a','0'*32,100)
        for t,action,hp in [(0,'start',100),(12000,'tick',62),(13000,'stop',62),(90000,'start',62),(101000,'tick',22),(113000,'tick',100)]:
            row=advance(json.loads(json.dumps(row)),action,0,t,{},lambda n:n-1)
            self.assertEqual(row['patrol']['fight']['hp'],hp)
        self.assertEqual(row['patrol']['deaths'],1)

    def test_lifesteal(self):
        from backend.patrol import fight
        s=dict(rooms=0,next='street',health=50,gear={'s3':dict(value=5)})
        # 25, 25 and 14 actual damage. 10% gives 6 HP, two counterattacks cost 38.
        self.assertEqual(fight(s,0)['health'],[50,52,33,36,17,18])
        s['gear']['s3']['value']=80
        s['health']=139
        r=fight(s,0)
        self.assertEqual(r['drain'],30)
        self.assertEqual(r['health'][1],140)
        self.assertLessEqual(max(r['health']),r['maximum'])

    def test_floor_heal_only_after_boss(self):
        row=grant_item(None,'a','0'*32,100)
        row['patrol']=dict(seed=0,progress=0,rooms=8,kills=8,souls=0,cases=0,health=42,prestige=100)
        for action,t,room,expected in [('start',0,8,42),('tick',5000,9,42),('tick',10000,10,100)]:
            row=advance(row,action,0,t,lambda:'a',lambda n:n-1)
            s=row['patrol']
            self.assertEqual((s['rooms'],s['fight']['hp']),(room,expected))


class Loot(unittest.TestCase):
    def test_exact_rates(self):
        from backend.patrol import loot_grade
        for kind,mult in [('street',1),('training',1),('boss',3),('gold',4)]:
            for luck in (0,50):
                start=0
                for grade,weight in enumerate([150,40,9,1]):
                    end=start+weight*mult*(100+luck)
                    for roll in (start,end-1):
                        self.assertEqual(loot_grade(kind,luck,lambda n:roll),grade)
                    start=end
                self.assertIsNone(loot_grade(kind,luck,lambda n:start))

    def test_no_guarantee(self):
        from backend.patrol import victory
        s=dict(farm=1,rooms=2,kills=0,seed=0,dryTraining=19)
        for i in range(500):
            victory(s,lambda n:n-1)
            self.assertNotIn('bag',s)

    def test_spares(self):
        from backend.patrol import stash
        s={}
        for i in range(13):
            stash(s,dict(id=i,slot='s1',stat=1,value=4))
        self.assertEqual([x['id'] for x in s['bag']],list(range(12)))

    def test_salvage_all(self):
        items=[dict(id=i,slot='s1',stat=1,value=4,rarity=i%4) for i in range(5)]
        s=dict(rooms=1,kills=5,seed=1,gear={'s1':items[0]},bag=items[1:],souls=499,cases=0,progress=0)
        row=dict(item='starter',patrol=s)
        sell=lambda r,ids:advance(r,'salvageall',ids,100,lambda:'a')
        self.assertEqual(sell(row,'1.2.3'),row)
        self.assertEqual(sell(row,'0.1.2.3.4'),row)
        updated=sell(row,'1.2.3.4')
        p=updated['patrol']
        self.assertEqual((p['cases'],p['souls'],p['bag'],p['gear']),(1,164,[],s['gear']))
        self.assertEqual(sell(updated,'1.2.3.4'),updated)

    def test_salvage(self):
        for grade,value in enumerate((10,25,50,80)):
            items=[dict(id=i,slot='s1',stat=1,value=4,rarity=grade) for i in (1,2,3)]
            s=dict(rooms=1,kills=3,seed=1,gear={'s1':items[0]},bag=items[1:],souls=499,cases=0,progress=0)
            row=dict(item='starter',patrol=s)
            updated=advance(row,'salvage',2,100,lambda:'a')
            p=updated['patrol']
            self.assertEqual((p['cases'],p['souls'],p['bag']),(1,value-1,[items[2]]))
            self.assertEqual(advance(updated,'salvage',2,101,lambda:'a'),updated)
            final=advance(updated,'salvage',1,102,lambda:'a')
            self.assertEqual(final,updated)
            self.assertEqual(final['patrol']['gear']['s1'],items[0])
            self.assertEqual(final['patrol']['souls'],value-1)
            swapped=advance(final,'equip',3,103,lambda:'a')
            self.assertEqual(advance(swapped,'salvage',3,104,lambda:'a'),swapped)
            sold=advance(swapped,'salvage',1,105,lambda:'a')
            self.assertEqual(sold['patrol']['souls'],2*value-1)
            self.assertEqual(final['item'],'starter')

    def test_existing_balance_crosses_old_price_without_extra_case(self):
        from backend.patrol import pay
        s=dict(souls=299,cases=2,kills=0)
        pay(s,10000,lambda n:1)
        self.assertEqual((s['souls'],s['cases']),(300,2))
        pay(s,1990000,lambda n:1)
        self.assertEqual((s['souls'],s['cases']),(499,2))
        pay(s,10000,lambda n:1)
        self.assertEqual((s['souls'],s['cases']),(0,3))

class CaseRequest(unittest.IsolatedAsyncioTestCase):
    async def test_complete_catalog(self):
        from backend.steam_login import CASE_TIERS
        from backend.patrol import receive
        from backend.reward_stack import stacks, move_stack
        from unittest.mock import AsyncMock
        site=AsyncMock()
        site.get.return_value=dict(steam='76561197960265729',expires=10**15)
        keys=[key for tier in CASE_TIERS for key in tier]
        row=grant_item(None,keys[0],'0'*32,100)
        row['patrol']=dict(opened=9,cases=1,progress=0)
        async def update(site,client,user,change):
            self.assertEqual(user,1)
            row.update(change(row))
        for index,key in enumerate(keys[1:],1):
            serial=index*100-1
            row['patrol'].update(opened=serial,cases=1)
            query='state='+'a'*64+f'&patrol=open&serial={serial}&choice={key}'
            await receive(site,None,query,update,None,CASE_TIERS)
            self.assertEqual(row['patrol']['prize'],key)
        entries=stacks(row)
        self.assertEqual(len(set(x.get('slot',0) for x in entries)),len(keys))
        self.assertFalse(any(40<=x.get('slot',0)<52 for x in entries))
        moved=move_stack(row,entries[-1]['claim'],40)
        self.assertEqual(moved['extras'][keys[-1]]['slot'],40)

    async def test_choice_limits(self):
        from backend.steam_login import CASE_TIERS
        for number in (1,9,10,19,20,21,30,40,60,80,90,99,100,101,110,120,200,300):
            allowed = (1,2,3,4) if number%100==0 else (2,3) if number%20==0 else ()
            row=dict(item='starter',claim='0'*32,patrol=dict(opened=number-1,cases=1,progress=0))
            for tier,keys in enumerate(CASE_TIERS,1):
                result=advance(row,'open',number-1,100,None,choice=keys[0],catalog=CASE_TIERS)
                if tier not in allowed:
                    self.assertEqual(result,row)
                else:
                    self.assertEqual(result['patrol']['prize'],keys[0])
                    self.assertEqual(result['patrol']['cases'],0)
            random_result=advance(row,'open',number-1,100,lambda:CASE_TIERS[3][0])
            self.assertEqual(random_result==row,bool(allowed))
