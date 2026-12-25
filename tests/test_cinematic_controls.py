"""Offline checks for the Unreal editor controller. No private art required."""
import math
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'worker'))
from cinematic_controls import Face
from cinematic_motion import sequence
from cinematic_skin import PARAMETERS, weights


class Values(dict):
    def set_scalar_parameter_value(self, name, value):
        self[name] = value

    def get_scalar_parameter_value(self, name):
        return self[name]

    def set_morph_target(self, name, value, remove):
        self[name] = value

    def override_animation_data(self, *args):
        pass


def controller():
    face = Face.__new__(Face)
    face.mesh, face.skin = Values(), Values()
    face.grooms, face.slots = {}, {'Forma3D Left iris':Values(), 'Forma3D Right eye':Values()}
    face.channels = ['blinkLeft','blinkRight','browLeft','browRight','pucker','squint',
                     'jawOpen','smile','gazeX','gazeXNeg','gazeY','gazeYNeg']
    return face


class TestFaceControls(unittest.TestCase):
    def test_all_regions_and_symmetric_rest(self):
        self.assertEqual(len(set(PARAMETERS)), 9)
        self.assertEqual(weights({}), dict.fromkeys(PARAMETERS,0.))
        w = weights(dict(blinkLeft=.8,browLeft=-.5))
        self.assertEqual(w['WrinkleBrowLeft'], -.5)
        self.assertGreater(w['WrinkleOrbitLeft'], 0.)
        self.assertEqual(w['WrinkleOrbitRight'], 0.)
        self.assertGreater(weights(dict(jawOpen=.7))['WrinkleMouth'], 0.)
        self.assertEqual(weights(dict(smile=2,pucker=1))['WrinkleSmileRight'], 1.)

    def test_pose_replacement_resets_gaze_and_materials(self):
        face = controller()
        face.apply(dict(gazeX=-.47, blinkLeft=1.,browLeft=-.4), optics=0., exertion=.88)
        self.assertEqual(face.mesh['gazeXNeg'], .47)
        self.assertEqual(face.skin['Exertion'], .88)
        self.assertEqual(face.slots['Forma3D Right eye']['Tear volume'], 0.)
        self.assertEqual(face.slots['Forma3D Left iris']['Refraction strength'], 0.)
        self.assertEqual(face.apply({}), dict.fromkeys(PARAMETERS,0.))
        self.assertEqual(face.mesh['gazeXNeg'], 0.)
        self.assertEqual(face.mesh['blinkLeft'], 0.)
        self.assertLessEqual(abs(face.mesh['browLeft']),.001)
        self.assertEqual(face.skin['Exertion'], 0.)
        self.assertEqual(face.slots['Forma3D Right eye']['Tear volume'],1.)
        self.assertEqual(face.slots['Forma3D Left iris']['Refraction strength'],1.)
        self.assertEqual(face.apply({'smile':1.},wrinkles=0.), dict.fromkeys(PARAMETERS,0.))
        self.assertEqual(face.mesh['smile'],1.)
        for pose in ({'smile':math.nan},{'unknown':1.}):
            with self.assertRaises(ValueError):
                face.apply(pose)

    def test_optical_offsets_and_upper_fold_reset_on_both_sides(self):
        face = controller()
        left,right = Values(),Values()
        face.slots.update({'Forma3D Left lid margins':left,'Forma3D Right lid margins':right,
                           'Forma3D Right pupil':Values()})
        face.apply(dict(gazeX=-.75,gazeY=.25,blinkRight=.77))
        self.assertEqual(left['Lid closure'],0.)
        self.assertAlmostEqual(right['Lid closure'],.77)
        for name in ('Forma3D Left iris','Forma3D Right pupil'):
            self.assertAlmostEqual(face.slots[name]['Gaze offset X'],-.75*2.65)
            self.assertAlmostEqual(face.slots[name]['Gaze offset Y'],.25*1.4)
        face.apply({})
        self.assertEqual(right['Lid closure'],0.)
        self.assertEqual(face.slots['Forma3D Right pupil']['Gaze offset Y'],0.)
        self.assertEqual(face.slots['Forma3D Left iris']['Gaze offset X'],0.)

    def test_tear_film_tracks_the_same_glance_across_the_optical_layers(self):
        face = controller()
        layers = [f'Forma3D {side} {part}' for side in ('Left','Right')
                  for part in ('eye','iris','pupil')]
        face.slots = {name:Values() for name in layers}
        for x,y,volume in ((.67,-.23,.41),(-1.,1.,0.),(0.,0.,1.)):
            face.apply({'gazeX':x,'gazeY':y},optics=volume)
            for name in layers:
                values = face.slots[name]
                self.assertAlmostEqual(values['Gaze offset X'],x*2.65)
                self.assertAlmostEqual(values['Gaze offset Y'],y*1.4)
                self.assertAlmostEqual(values['Tear volume'],volume)
                if not name.endswith(' eye'):
                    self.assertAlmostEqual(values['Refraction strength'],volume)

    def test_two_blinks_and_recovery(self):
        config = sequence()
        self.assertEqual(len(config['shots']),4*config['fps'])
        face = controller()
        closed = []
        for i,shot in enumerate(config['shots']):
            self.assertEqual(shot['name'], 'img%04d'%(i+1))
            face.apply(shot['pose'])
            if face.mesh['blinkRight']>.99 and face.mesh['blinkLeft']>.99:
                closed.append(i)
        self.assertEqual(closed,[12,71])
        self.assertLess(face.mesh['blinkLeft'],.001)
        self.assertLess(face.mesh['smile'],.01)


if __name__ == '__main__':
    unittest.main()
