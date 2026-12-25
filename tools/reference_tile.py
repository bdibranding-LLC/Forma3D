"""Use a Forma3D skin tile on an aligned face with an authored single UV atlas."""
import json
from pathlib import Path
import numpy as np
from reference_apply import raster, smooth, tile, unit


def read_skin(path):
    if Path(path).stat().st_size > 8*1024**2+1024:
        raise ValueError('Oversized tile')
    data = Path(path).read_bytes()
    pos = 4 + int.from_bytes(data[:4], 'little')
    meta = json.loads(data[4:pos])
    size = meta['size']
    if (meta['version'] != 1 or meta['kind'] != 'skin' or not 1 <= size <= 1024
            or not .001 <= meta['scale'] <= 1000):
        raise ValueError('Use a skin tile with a physical size in metres')
    maps = {}
    for name in meta['maps']:
        channels = {'color': 3, 'normal': 3, 'roughness': 1, 'ao': 1}[name]
        count = channels*size*size
        maps[name] = np.frombuffer(data, 'u1', count, pos).reshape(size,size,channels)/255.
        pos += count
    if pos != len(data) or len(maps) != len(meta['maps']) or 'color' not in maps:
        raise ValueError('Invalid tile channels')
    slopes = maps.get('normal', np.full((size,size,3),.5))[:,:,:2]*2.-1
    rough = maps.get('roughness', np.zeros((size,size,1)))
    detail = np.concatenate([maps['color'],rough,slopes],axis=2)
    return (detail-detail.mean((0,1))).astype('f4'), size/(meta['scale']*1000.)


def finish_skin(mesh, maps, path, cfg):
    """In place on RGBA8 maps. Preserve the skin mask, metalness and alpha."""
    detail, ppm = read_skin(path)
    color, normal, orm = [maps[k] for k in ('color','normal','orm')]
    size = len(color)
    if any(a.shape != (size,size,4) or a.dtype != np.uint8 for a in (color,normal,orm)):
        raise ValueError('Use matching square RGBA8 maps')
    ids, xyz, frame = raster(mesh, cfg, size)
    a, low, high, back = cfg['bounds']
    touched = 0
    for start in range(0,len(ids),150000):
        group = slice(start,start+150000)
        ix = np.unravel_index(ids[group],(size,size))
        x,y,z = xyz[group].T
        pigment = color[ix][:,:3].astype('f4')/255.
        rough = orm[ix][:,1].astype('f4')/255.
        n = normal[ix][:,:3].astype('f4')/127.5-1.
        tissue = smooth(.06,.42,orm[ix][:,0]/255.) * smooth(.3,.62,pigment[:,0])
        mask = tissue*smooth(a,a-16,abs(x))*smooth(low,low+16,y)*smooth(high,high-19,y)*smooth(back,back+30,z)
        def region(cx,cy,w,h):
            return np.exp(-((abs(x)-cx)/w)**2-((y-cy)/h)**2)
        eye = region(31,0,17,9)
        lip = region(0,-64,24,10)
        nose = region(0,-26,15,24)
        cheek = region(31,-24,22,17)
        forehead = region(0,31,42,22)
        beard = region(21,-77,40,21)*(1.-lip)
        # Warp in millimetres to break up repetition without a UV seam.
        u = x+.28*z*np.tanh(x/25.)+.54*np.sin(.29*y+.12*x)+.17*np.cos(.48*x-.71*y)
        v = -y+.13*z+.64*np.sin(.28*x-.16*y)+.21*np.cos(.39*x+.48*y)
        # Incommensurate scales and rotated samples suppress repeated landmarks.
        # Rotate sampled slopes back into the original anatomical plane.
        patch = np.zeros((len(u),6),dtype='f4')
        for angle, zoom, phase in ((.17,.96,.1),(-.98,1.27,.62),(2.19,.79,.37)):
            c, sn = np.cos(angle), np.sin(angle)
            sampled = tile(detail, (c*u+sn*v)*ppm*zoom+len(detail)*phase,
                           (c*v-sn*u)*ppm*zoom+len(detail)*phase*.6)
            patch[:,:4] += sampled[:,:4]
            patch[:,4] += c*sampled[:,4]+sn*sampled[:,5]
            patch[:,5] += c*sampled[:,5]-sn*sampled[:,4]
        patch *= 1./np.sqrt(3.)
        level = mask*(1.-.75*eye)*(1.-.84*lip)
        lum = patch[:,:3] @ [.23,.55,.22]
        # Use correlated pigment and relief, keeping dark pores and subtle chroma.
        pigment += level[:,None]*np.clip(.42*patch[:,:3]+.41*lum[:,None],-.023,.021)
        pigment += mask[:,None]*(beard[:,None]*[-.031,-.014,-.003]+cheek[:,None]*[.003,.003,.009])
        oil = np.clip(.93*nose+.65*forehead+.37*cheek,0,1)
        rough += level*(np.clip(4.1*patch[:,3]-.47*lum,-.065,.075)-.055*oil+.012*beard)
        slopes = np.einsum('nij,nj->ni',frame[group],patch[:,4:])
        n[:,:2] += (level*(2.4+.8*nose+.36*cheek))[:,None]*np.clip(slopes,-.058,.058)
        color[ix+(slice(3),)] = np.rint(np.clip(pigment,0.,1.)*255).astype('u1')
        orm[ix+(1,)] = np.rint(np.clip(rough,0.,1.)*255).astype('u1')
        use = level > 0
        normal[tuple(k[use] for k in ix)+(slice(3),)] = np.rint((unit(n[use])+1)*127.5).astype('u1')
        touched += int(np.count_nonzero(use))
    return touched
