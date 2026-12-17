"""Brandon forearm coordinates shared by the exporter and animation checks."""
import numpy as np

SLEEVES = ('Fleece', 'Rib', 'Seams')


def axes(side):
    sign = 1 if side == 'L' else -1
    return np.array([[0,0,-sign,0],[0,-1,0,0],[-sign,0,0,0],[0,0,0,1]], dtype=float)


def wrist_matrix(rig, side):
    bone = rig.pose.bones['DEF-forearm.'+side+'.001']
    m = np.asarray(rig.matrix_world @ bone.matrix).copy()
    m[:3,3] = rig.matrix_world @ bone.tail
    return m @ axes(side)


def sleeve_mask(xyz, transform):
    x,y,z = (xyz @ transform[:3,:3].T + transform[:3,3]).T
    t = np.clip((.225-y)/.18, 0, 1)
    return (t*t*(3-2*t) * (x*x+z*z < .105**2) * (y > -.045)).astype('f4')
