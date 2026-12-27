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
            if i==19:self.assertEqual(state['next'],'boss')
        self.assertEqual(state['cases'],1)
        self.assertEqual(state['souls'],27)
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
