import json
import hashlib
import unittest
from unittest.mock import AsyncMock, patch
from urllib.parse import urlencode

import httpx

from backend import duels, steam_login


class Duels(unittest.IsolatedAsyncioTestCase):
    def test_thresholds(self):
        for floor in [0,1000,2000,5000,10000]:
            self.assertEqual(duels.rating(floor,False), floor)
            self.assertEqual(duels.rating(floor+12,False), floor)
            self.assertEqual(duels.rating(floor+75,False), floor+50)
            self.assertEqual(duels.rating(floor+975,True), floor+1000)

    async def test_engine(self):
        tiers={k:t for t,row in enumerate(steam_login.CASE_TIERS) for k in row}
        row=dict(item='upgrade_long_range',slot=40,extras={
            'a':dict(item='upgrade_clip_size',slot=51),
            'b':dict(item='upgrade_fleetfoot_boots',slot=39)})
        team=duels.equipment(row,tiers)
        result=await duels.matchup([team,team])
        self.assertEqual(result['odds'],5000)
        self.assertEqual(result['stats'][0]['total'],77.25)
        row['copies']=2
        improved=duels.equipment(row,tiers)
        armor=duels.equipment(dict(item='upgrade_improved_bullet_armor',slot=41),tiers)
        result=await duels.matchup([improved,armor])
        self.assertGreater(result['stats'][0]['penalty'],0)
        self.assertEqual(result['stats'][0]['bonus'],2.52)
        full=[dict(key=k,tier=3,copies=1) for k in steam_login.CASE_TIERS[3][:12]]
        self.assertEqual((await duels.matchup([[],full]))['odds'],100)

    async def test_consent_limits_and_replay(self):
        arena={}
        async def fight(a,b):
            return await duels.matchup([[],[]])
        async def run(a,b,action,n=1,t=100000):
            return await duels.transition(arena,a,b,action,str(n),t,fight)
        self.assertEqual(await run(1,1,'send'),'invalid')
        self.assertEqual(await run(1,2,'send'),'sent')
        self.assertEqual(await run(1,2,'accept'),'expired')
        self.assertEqual(await run(3,1,'accept'),'expired')
        self.assertEqual(await run(2,1,'accept',2),'expired')
        self.assertEqual(await run(2,1,'decline'),'declined')
        self.assertEqual(await run(2,1,'accept'),'expired')
        for n in range(2,6):
            t=n*100000
            if n==5:
                self.assertEqual(await run(1,2,'send',n,t),'limit')
                self.assertEqual(await run(2,1,'send',n,t),'limit')
                break
            self.assertEqual(await run(1,2,'send',n,t),'sent')
            self.assertEqual(await run(2,1,'accept',n,t),'fought')
            self.assertEqual(await run(2,1,'accept',n,t),'expired')
            battle=arena['u2']['last']
            hp=[100,100]
            for i,damage in battle['hits']: hp[i]-=damage
            self.assertEqual(hp[1-battle['winner']],0)
            self.assertGreater(hp[battle['winner']],0)
            self.assertEqual(arena['u1']['last'],battle)
        self.assertEqual(sum(p.get('wins',0) for p in arena.values()),3)
        self.assertEqual(await run(2,1,'send',6,90000000),'sent')
        self.assertEqual(await run(2,1,'cancel',6,90000100),'cancelled')
        await run(3,1,'send',6,600000)
        self.assertEqual(await run(1,3,'accept',6,910000),'expired')

    async def test_session_and_atomic_conflict(self):
        site=AsyncMock()
        site._token.return_value='test'
        site.get.return_value=None
        query=urlencode(dict(state='a'*64,duel='send',other=2,id='c'*32,request='d'*32))
        await duels.receive(site,None,query,[])
        site._token.assert_not_awaited()
        site.get.assert_awaited_once_with(None,'steamLogin/verified/'+hashlib.sha256(b'a'*64).hexdigest())
        site.get.return_value=dict(steam=str(duels.BASE+1),expires=9999999999999)
        writes=[]
        def db(req):
            if req.method=='GET':
                return httpx.Response(200,json={'u1':{'mmr':1000}},headers={'etag':str(len(writes))})
            self.assertEqual(req.headers['if-match'],str(len(writes)))
            writes.append(json.loads(req.content))
            return httpx.Response(412 if len(writes)==1 else 200)
        with patch.object(duels.config,'FIREBASE_DB_URL','https://db.test'):
            async with httpx.AsyncClient(transport=httpx.MockTransport(db)) as client:
                await duels.receive(site,client,query,[])
        self.assertEqual(len(writes),2)
        self.assertEqual(writes[-1]['u1']['out'],writes[-1]['u2']['in']['u1'])
        self.assertEqual(writes[-1]['u1']['mmr'],1000)

    async def test_cosmetic_choice_and_frozen_replay(self):
        arena={}
        async def run(uid,target,action):
            async def fight(a,b):
                return await duels.matchup([[],[]])
            return await duels.transition(arena,uid,target,action,'abc',1234567,fight)
        for hero in duels.ROSTER:
            self.assertEqual(await run(6,hero,'select'),'selected')
        self.assertEqual(await run(6,999999,'select'),'invalid')
        await run(6,6,'select')
        await run(9,20,'select')
        await run(6,9,'send')
        await run(9,6,'accept')
        await run(6,1,'select')
        self.assertEqual(arena['u6']['last']['heroes'],[6,20])
        self.assertEqual(arena['u9']['last']['odds'],5000)
