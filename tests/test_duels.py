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
        async def fight(a,b,heroes):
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
            async def fight(a,b,heroes):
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

    async def test_queue_range_and_single_settlement(self):
        for gap in (0, 500, 501):
            arena = {'u1': {'mmr': 1000}, 'u2': {'mmr': 1000+gap}}
            fight = AsyncMock(return_value={'winner': 1, 'hits': [[0, 10]]})
            async def run(uid, action, when=1000):
                return await duels.transition(arena, uid, uid, action, str(uid), when, fight)
            self.assertEqual(await run(1, 'join'), 'queued')
            self.assertEqual(await run(1, 'join'), 'searching')
            if gap > 500:
                self.assertEqual(await run(2, 'join'), 'queued')
                fight.assert_not_awaited()
                continue
            self.assertEqual(await run(2, 'join'), 'matched')
            fight.assert_not_awaited()
            nonce=arena['u1']['draft']['id']
            self.assertEqual(await duels.transition(arena,1,1,'timeout',nonce,61000,fight),'fought')
            self.assertEqual(await run(1, 'renew'), 'closed')
            self.assertEqual(await run(2, 'join'), 'closed')
            self.assertEqual(await run(1, 'leave'), 'closed')
            fight.assert_awaited_once_with(1, 2, arena["u1"]["last"]["heroes"])
            for player in arena.values():
                self.assertNotIn('search', player)
            self.assertEqual(arena['u1']['last'], arena['u2']['last'])
            self.assertEqual(arena['u2']['mmr'], 1025+gap)

    async def test_queue_liveness_and_cancel(self):
        arena = {}
        fight = AsyncMock()
        async def run(uid, action, nonce, now):
            return await duels.transition(arena, uid, uid, action, nonce, now, fight)
        self.assertEqual(await run(1,'join','a',1000),'queued')
        self.assertEqual(await run(1,'renew','a',25000),'queued')
        self.assertEqual(arena['u1']['search']['since'],1000)
        self.assertEqual(await run(1,'leave','a',50000),'left')
        self.assertEqual(await run(1,'join','b',51000),'queued')
        self.assertEqual(await run(1,'leave','a',52000),'closed')
        self.assertEqual(await run(2,'join','c',100000),'queued')
        self.assertEqual(await run(1,'renew','b',101000),'closed')
        fight.assert_not_awaited()

    async def test_queue_includes_capped_pairs_and_picks_closest(self):
        arena = {f'u{i}':dict(mmr=mmr,search=dict(id=str(i),since=i,until=50000))
                 for i,mmr in enumerate([1100,1050,1000,1050],1)}
        arena['u5']=dict(mmr=1000,pairs={'u3':[10,20,30]})
        fight=AsyncMock(return_value={'winner':0,'hits':[[1,10]]})
        self.assertEqual(await duels.transition(arena,5,5,'join','new',10000,fight),'matched')
        nonce=arena['u5']['draft']['id']
        await duels.transition(arena,5,1,'timeout',nonce,70000,fight)
        fight.assert_awaited_once_with(3,5,arena["u3"]["last"]["heroes"])

    async def test_repeat_queue_and_direct_limits_are_independent(self):
        arena={}
        async def fight(a,b,heroes):
            return {'winner':0,'hits':[[1,10]]}
        async def run(a,b,action,n):
            return await duels.transition(arena,a,b,action,str(n),n*100000,fight)
        for n in range(1,15):
            if 11 <= n <= 13:
                self.assertEqual(await run(1,2,'send',n),'sent')
                self.assertEqual(await run(2,1,'accept',n),'fought')
            else:
                self.assertEqual(await run(1,1,'join',n),'queued')
                self.assertEqual(await run(2,2,'join',n),'matched')
                nonce=arena['u1']['draft']['id']
                self.assertEqual(await duels.transition(arena,1,1,'timeout',nonce,n*100000+60000,fight),'fought')
        self.assertEqual(arena['u1']['wins'],14)
        self.assertEqual(arena['u2']['losses'],14)
        self.assertEqual(arena['u1']['mmr'],350)
        self.assertEqual(await run(2,1,'send',15),'limit')
        self.assertEqual(await run(1,2,'send',15),'limit')
        self.assertEqual(await run(2,1,'send',900),'sent')

    def test_public_ladder(self):
        self.assertEqual(duels.standings({
            'u1': {'wins':1, 'mmr':25, 'last':{'players':[1,2]}},
            'u2': {'losses':1, 'mmr':0, 'in':{'u1':{}}},
            'u3': {'hero':6}, 'u4': {'search':{}},
        }), {'u1': {'mmr':25,'wins':1,'losses':0},'u2': {'mmr':0,'wins':0,'losses':1}})

class Draft(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.arena={}
        self.fight=AsyncMock(return_value=dict(winner=0,hits=[[0,10]]))
        for uid in (1,2):
            await duels.transition(self.arena,uid,uid,'join',str(uid),1000,self.fight)
        self.nonce=self.arena['u1']['draft']['id']

    async def act(self,uid,verb,hero,now=2000):
        return await duels.transition(self.arena,uid,hero,verb,self.nonce,now,self.fight)

    async def test_timeout_once_per_pair(self):
        site=AsyncMock()
        site.get.return_value=self.arena
        with patch.object(duels,"commit",new_callable=AsyncMock,return_value="fought") as commit, patch.object(duels.time,"time",return_value=61):
            await duels.expire_drafts(site,None,[])
            commit.assert_awaited_once_with(site,None,[],1,1,"timeout",self.nonce)

    async def test_full_selection(self):
        a,b,c,d=duels.ROSTER[:4]
        self.assertEqual(await self.act(1,'pick',a),'invalid')
        self.assertEqual(await self.act(1,'ban',a),'drafted')
        self.assertEqual(await self.act(1,'ban',b),'invalid')
        self.assertEqual(await self.act(2,'ban',b),'drafted')
        self.assertEqual(self.arena['u1']['draft']['until'],42000)
        self.assertEqual(await self.act(1,'pick',b),'invalid')
        self.assertEqual(await self.act(2,'pick',a),'invalid')
        self.assertEqual(await self.act(1,'pick',c),'drafted')
        self.assertEqual(await self.act(1,'pick',d),'invalid')
        self.assertEqual(await self.act(2,'join',2),'busy')
        self.assertEqual(await self.act(2,'patrolhero',a),'selected')
        self.fight.assert_not_awaited()
        self.assertEqual(await self.act(2,'pick',d),'fought')
        self.assertEqual(await self.act(2,'pick',d),'closed')
        self.assertEqual(self.arena['u1']['last']['heroes'],[c,d])
        self.assertEqual(self.arena['u2']['patrolHero'],a)
        self.fight.assert_awaited_once()

    async def test_timeout_and_reconnect(self):
        a,b=duels.ROSTER[:2]
        await self.act(2,'ban',a)
        self.arena=json.loads(json.dumps(self.arena))
        self.assertEqual(await self.act(1,'ban',b,21000),'invalid')
        self.assertEqual(await self.act(1,'pick',b,21000),'invalid')
        self.assertEqual(await self.act(1,'timeout',1,21000),'drafted')
        bans=self.arena['u1']['draft']['bans']
        self.assertEqual(bans['u2'],a)
        self.assertNotEqual(bans['u1'],a)
        self.assertEqual(await self.act(1,'pick',bans['u1'],21001),'invalid')
        b=next(h for h in duels.ROSTER if h not in bans.values())
        self.assertEqual(await self.act(1,'pick',b,21002),'drafted')
        self.assertEqual(await self.act(1,'timeout',1,60999),'wait')
        self.assertEqual(await self.act(1,'timeout',1,61000),'fought')
        self.assertEqual(self.arena['u1']['last']['heroes'][0],b)
        self.assertNotIn(a,self.arena['u1']['last']['heroes'])
        self.assertEqual(await self.act(1,'timeout',1,61001),'closed')
        self.fight.assert_awaited_once()

    async def test_no_bans_and_scheduler(self):
        site=AsyncMock()
        site.get.return_value=self.arena
        async def run(*args):
            return await self.act(1,'timeout',1,21000)
        with patch.object(duels,'commit',side_effect=run), patch.object(duels.time,'time',return_value=21):
            self.assertEqual(await duels.expire_drafts(site,None,[]),61000)
        bans=self.arena['u1']['draft']['bans']
        self.assertEqual(bans,self.arena['u2']['draft']['bans'])
        self.assertEqual(len(set(bans.values())),2)
        self.assertEqual(await self.act(1,'timeout',1,61000),'fought')
        self.assertTrue(set(bans.values()).isdisjoint(self.arena['u1']['last']['heroes']))

    async def test_same_ban_retry(self):
        a,b=duels.ROSTER[:2]
        self.assertEqual(await self.act(2,'ban',a),'drafted')
        self.assertEqual(await self.act(1,'ban',a),'invalid')
        self.assertEqual(await self.act(1,'ban',b),'drafted')
        self.assertEqual(self.arena['u2']['draft']['bans'],{'u1':b,'u2':a})

class PassiveCombat(unittest.IsolatedAsyncioTestCase):
    async def test_passive_roster_and_hits(self):
        for i in range(0,len(duels.ROSTER),2):
            pair=duels.ROSTER[i:i+2]
            result=await duels.matchup([[],[]],pair)
            self.assertTrue(result['events'])
            hp=[100,100]
            for target,loss in result['hits']:
                hp[target]-=loss
            self.assertEqual(hp[1-result['winner']],0)
            self.assertGreater(hp[result['winner']],0)
        duel=await duels.matchup([[],[]],[64,64])
        self.assertIn('Кровотечение',duel['events']['h3'])
        self.assertIn('Кровотечение',duel['events']['h6'])
