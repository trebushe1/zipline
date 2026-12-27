import unittest
from backend.broadcasts import initial_buildings


class Baseline(unittest.TestCase):
    def setUp(self):
        self.rows = [dict(tick=114258, delta_type="create", tier=3, team=t, hp=15) for t in (2,3)]
        self.rows.append(dict(tick=114258, delta_type="create", tier=1, team=2, hp=7555, lane=4))
        for cx in (64,58):
            self.rows.append(dict(tick=114258,delta_type="create",tier=2,team=2,hp=5000,
                                  cx=cx,cy=48,vx=299,vy=657))

    def test_late_join(self):
        states=initial_buildings(self.rows)
        self.assertEqual(len(states),16)
        self.assertEqual({k for k,v in states.items() if v},{(0,7),(0,10),(0,11)})

    def test_incomplete(self):
        self.assertEqual(initial_buildings(self.rows[1:]),{})
        self.assertEqual(initial_buildings(self.rows[:2]),{})
        self.rows[-1]["delta_type"]="update"
        self.assertEqual(initial_buildings(self.rows),{})
