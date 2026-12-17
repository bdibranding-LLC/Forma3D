"""Sample the editable, centered v48 glTF skin in millimeters to fit the upper-lip strands.
Run from the Forma folder with Python and numpy. No source assets are changed.
"""
from pathlib import Path
import json
import numpy as np

from strand_surface import surface, SCALE

rng = np.random.default_rng(775635)
rand = rng.uniform

t = np.linspace(0., 1., 8)
span = [0, 4, 8, 12, 16, 20, 24, 27, 30]


def paths():
    """Interleave the two sides so density changes preserve the whole outline."""
    for _ in range(740):
        for side in (-1, 1):
            # Feather the philtrum and the ends. Two staggered depth layers
            # carry hair from under the nose down into the existing whiskers.
            x = np.interp(rand(), [0, .051, .32, .68, .88, 1], [.1, 2, 10, 21, 26, 29.4])
            top = np.interp(x, span, [1601.1, 1602.3, 1602, 1601, 1599.5, 1597, 1594.6, 1592, 1589])
            base = np.interp(x, span, [1595.2, 1594.8, 1594, 1593.5, 1592.5, 1591, 1589, 1587, 1585])
            corner = np.clip((x-20)/7, 0., 1.)
            y = top + rng.normal(0, .53) - (top-base)*rand()**1.17 + corner*rand(-.7, 2.3)
            end = np.interp(x, span, [1589, 1588.7, 1588, 1587.4, 1586.5, 1585, 1583, 1581.5, 1580])
            fall = min(y-end+corner*3.4, rand(6.8, 11.3)) + rng.normal(0, .6)
            sweep = np.interp(x, span, [1.2, 2.8, 3.7, 4.1, 4.1, 3.7, 3, 1.9, .7])
            sweep = sweep*(1.-corner) + corner*(27.8-x)
            curl, wave = rng.normal(.45, .34), rng.normal(0., .16)
            xx = x + (sweep+rng.normal(0, .70))*t + curl*np.sin(np.pi*t)
            xx += wave*np.sin(2*np.pi*t)
            yy = y - fall*t*(.84+.16*t)
            yield (side*xx, yy, rand(.64, 1.14), rand(.8, 1.8),
                   round(rand(62, 90)), round(rand(63, 130)))


def sample(skin, x, y):
    z = skin[np.rint((y-1569)*SCALE).astype(int), np.rint((x+43)*SCALE).astype(int)]
    assert np.all(z > 80.)
    return z


def guide(pair, path, bare, matched):
    x, y, amount, lift, radius, brightness = path
    if not matched:
        # Reverse the existing lip preset's corner widening over the same
        # vertical band. Skin depth is sampled on the actual older shape.
        w = np.clip((1599.5-y)/8.5, 0., 1.)
        w = w*w*(3.-2.*w)
        x = x / (1.+.183*w)
        y = y - np.interp(abs(x), [10, 21], [2.92, 1.3])*w
    envelope = sample(pair[0], x, y)
    skin = sample(pair[1], x, y) if bare else envelope
    # Dyed mustaches sit on the clean face. Fill the space between that
    # skin and the old outer fibers without copying their detached roots.
    height = np.maximum(0., envelope-skin)
    z = skin + height * amount * np.minimum(1., t*1.85)
    z += lift * np.interp(t, [0., .24, .58, .84, 1.], [0., .71, 1.28, 1.27, .88])
    # Round the sharp shoulder where the scan changes from skin to hair.
    for _ in range(4):
        z[1:-1] = np.maximum(skin[1:-1]+.22, (z[:-2]+2*z[1:-1]+z[2:])*.25)
    z[0] = skin[0]-.22
    xyz = np.stack([x, y-1650., z], 1)
    return [radius, brightness, *np.rint(xyz.ravel()*100).astype(int).tolist()]


def generate():
    shapes = list(paths())
    guides = {}
    for matched in (True, False):
        folder = 'photo-lips/' if matched else ''
        data = Path('public/studio/'+folder+'brandon.glb').read_bytes()
        pair = [surface(data, name, 43, 1569) for name in ('Head', 'BareHead')]
        for bare in (False, True):
            key = 'mustache'+('Bare' if bare else '')+('' if matched else 'Previous')
            guides[key] = [guide(pair, p, bare, matched) for p in shapes]
    Path('worker/mustache_guides.json').write_text(json.dumps(guides, separators=(',', ':'))+'\n')


if __name__ == '__main__':
    generate()
