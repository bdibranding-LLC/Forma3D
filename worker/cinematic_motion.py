"""Deterministic four-second facial rig check, one genuine scene capture per pose."""
import math


def sequence():
    def bell(t, center, width):
        return math.exp(-((t-center)/width)**2)

    shots=[]
    for frame in range(96):
        t=frame/24.
        blink=max(bell(t,12/24,.069),bell(t,71/24,.077))
        smile=.81*bell(t,2.48,.52)
        pose=dict(blinkLeft=blink,blinkRight=blink,
                  gazeX=-.54*bell(t,1.05,.34)+.34*bell(t,3.1,.34),
                  gazeY=.14*bell(t,1.24,.44),
                  browLeft=.78*bell(t,1.16,.32)+.34*smile,browRight=.46*smile,
                  pucker=.68*bell(t,1.68,.14)+.42*bell(t,2.02,.12),
                  jawOpen=.45*bell(t,1.28,.13)+.56*bell(t,1.8,.16)+.24*bell(t,2.2,.17),
                  smile=smile,squint=.24*smile)
        shots.append(dict(name='img%04d'%(frame+1),pose=pose,fov=12.9,dist=124,
                          angle=5.,pivot=1.,eye=166.8,z=164.5))
    shots[0].update(time=2.,frames=45)
    return dict(shots=shots,size=[960,1120],time=.0,frames=9,fps=24)
