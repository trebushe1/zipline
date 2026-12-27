import unittest
from backend.patrol import advance
from backend.reward_stack import grant_item

class Patrol(unittest.TestCase):
    def setUp(self):
        self.row=grant_item(None,'a','0'*32,100)
    def step(self,action,ms,serial=0,item='b',draw=lambda n:n-1):
        self.row=advance(self.row,action,serial,ms,{'a':0},lambda:item,draw)
        return self.row['patrol']
    def test_clock(self):
        self.step('start',100)
        self.step('tick',12100)
        self.assertEqual(self.step('tick',12100)['kills'],1)
        self.assertEqual(self.step('tick',1000000)['kills'],1)
        self.step('stop',1001000)
        self.assertEqual(self.step('tick',1025000)['kills'],1)
        self.row['slot']=40
        self.assertLess(self.step('start',1030000)['period'],12000)
    def test_awards(self):
        self.step('start',100)
        for i in range(1,181):
            state=self.step('tick',100+12000*i)
            if i==9:self.assertEqual(state['next'],'boss')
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
        self.assertEqual(self.step('open',13000)['cases'],1)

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
        for record,period in [(0,2000000),(10,1800000),(100,1800000)]:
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
            s=self.step('tick',t)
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
        s=self.step('start',0)
        t=0
        for _ in range(10):
            t+=s['period']
            s=self.step('tick',t)
        self.assertEqual((s['deaths'],s['farm'],s['rooms'],s['kills']),(1,3,9,9))
        self.assertNotIn('choice',s)
        for left in (2,1,0):
            t+=s['period']
            s=self.step('tick',t)
            self.assertEqual((s['farm'],s['rooms']),(left,9))
        self.assertTrue(s['gear'])
        self.assertEqual(s['next'],'boss')
        self.assertEqual(s['kills'],12)

    def test_combat_math(self):
        from backend.patrol import fight
        s=dict(rooms=9,next='boss')
        self.assertFalse(fight(s,0,0)['won'])
        self.assertTrue(fight(s,300,0)['won'])
        self.assertTrue(fight(s,0,50)['won'])
