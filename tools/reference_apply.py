"""Synthesize a new regional skin finish on an aligned, unrigged GLB. Run in Blender."""
from pathlib import Path
import json
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reference_pbr import Surface


def smooth(a,b,x):
    t = np.clip((x-a)/(b-a),0,1)
    return t*t*(3-2*t)


def unit(x):
    return x/np.maximum(np.linalg.norm(x,axis=-1,keepdims=True),1e-10)


def synthesize(bank, name, dims, rng):
    # Real noise guarantees conjugate symmetry along the DC and Nyquist columns.
    phase = np.fft.rfft2(rng.standard_normal(dims))
    phase /= np.maximum(abs(phase),1e-12)
    f = bank[name+'_spectrum'] * phase[:,:,None]
    raw = np.fft.irfft2(f,s=dims,axes=(0,1)).reshape(-1,6)
    q = bank[name+'_quantiles']
    values = np.empty_like(raw)
    # Restore the measured channel histograms, including sparse dark detail.
    for i in range(6):
        values[np.argsort(raw[:,i]),i] = np.interp(np.linspace(0,len(q)-1,len(raw)),np.arange(len(q)),q[:,i])
    return (values-values.mean(axis=0)).reshape((*dims,6)).astype('f4')


def raster(mesh, cfg, size, *, attributes=None):
    # Align local-space coordinates to millimetres, with +Z toward the viewer.
    xyz = mesh.xyz * cfg['mmPerUnit'] - np.array(cfg['origin'])
    tri,uv = mesh.faces,mesh.uv
    if np.min(uv)<0 or np.max(uv)>1:
        raise ValueError('Only one non-repeating atlas is supported')
    uvs = uv[tri]*size-.5
    t = xyz[tri]
    extent = cfg['bounds']
    front = (t[:,:,2].max(axis=1)>extent[3]) & (t[:,:,0].min(axis=1)<extent[0])
    front &= t[:,:,0].max(axis=1)>-extent[0]
    front &= (t[:,:,1].min(axis=1)<extent[2]) & (t[:,:,1].max(axis=1)>extent[1])
    uvs,t = uvs[front],t[front]
    a,b = (uvs[:,i]-uvs[:,0] for i in (1,2))
    det = a[:,0]*b[:,1]-b[:,0]*a[:,1]
    good = abs(det)>1e-6
    if not good.any():
        raise ValueError('No non-degenerate triangles within the target bounds')
    a,b,det,uvs,t = (v[good] for v in (a,b,det,uvs,t))
    # Material-space tangent basis. GLB pixel V grows downwards.
    du = (t[:,1]-t[:,0])*b[:,1:2]-(t[:,2]-t[:,0])*a[:,1:2]
    dv = (t[:,1]-t[:,0])*b[:,:1]-(t[:,2]-t[:,0])*a[:,:1]
    tangents = unit(du/det[:,None])
    bv = dv/det[:,None]
    bitangents = unit(bv-(bv*tangents).sum(1,keepdims=True)*tangents)
    if attributes is not None:
        values = np.asarray(attributes)
        if values.ndim != 2 or len(values) != len(xyz) or not np.isfinite(values).all():
            raise ValueError('Expected finite per-vertex channels')
        t = np.concatenate([t,values[tri[front][good]]],axis=-1)
    low = np.maximum(0,np.ceil(uvs.min(axis=1)).astype(int))
    high = np.minimum(size-1,np.floor(uvs.max(axis=1)).astype(int))
    counts = (high-low+1).prod(1)
    if counts.sum()>size*size*16 or counts.max()>1000000:
        raise ValueError('Oversized or overlapping atlas')
    ids,locations,basis = [],[],[]
    for start in range(0,len(t),1024):
        n = counts[start:start+1024]
        ix = np.repeat(np.arange(start,start+len(n)),n)
        w = high[ix,0]-low[ix,0]+1
        k = np.arange(len(ix))-np.repeat(np.cumsum(n)-n,n)
        x,y = low[ix,0]+k%w,low[ix,1]+k//w
        dx,dy = x-uvs[ix,0,0],y-uvs[ix,0,1]
        i = (dx*b[ix,1]-dy*b[ix,0])/det[ix]
        j = (dy*a[ix,0]-dx*a[ix,1])/det[ix]
        hit = (i>=0)&(j>=0)&(i+j<=1)
        ii = ix[hit]
        ids.append((y[hit]*size+x[hit]).astype('i4'))
        pts = t[ii,0]+(t[ii,1]-t[ii,0])*i[hit,None]+(t[ii,2]-t[ii,0])*j[hit,None]
        locations.append(pts.astype('f4'))
        basis.append(np.stack([tangents[ii,:2],bitangents[ii,:2]],axis=1).astype('f4'))
    indices,unique = np.unique(np.concatenate(ids),return_index=True)
    return indices,np.concatenate(locations)[unique],np.concatenate(basis)[unique]


def tile(data,x,y):
    h,w = data.shape[:2]
    i,j = np.floor(x).astype(int)%w,np.floor(y).astype(int)%h
    u,v = (x%1)[:,None],(y%1)[:,None]
    return ((data[j,i]*(1-u)+data[j,(i+1)%w]*u)*(1-v)
            +(data[(j+1)%h,i]*(1-u)+data[(j+1)%h,(i+1)%w]*u)*v)


def field(tiles, params, points, ppm, settings):
    x,y,z = points.T
    # Low-amplitude domain warp avoids visible repeated samples and is continuous
    # across UV chart cuts. The same coordinates drive pigment, pores and shine.
    depth = settings.get('depthWarp', .21)
    u = ppm*(x+depth*(z-settings.get('depthCenter',0))*np.tanh(x/30)
             +.64*np.sin(y*.42+x*.16)+.16*np.cos(x*.79-y*.6))
    v = ppm*(-y+.14*z+.57*np.sin(x*.29-y*.15)+.13*np.cos(y*.95+x*.55))
    weight = np.zeros(len(x),'f4')
    detail = np.zeros((len(x),6),'f4')
    level = np.zeros((len(x),4),'f4')
    density = np.zeros(len(x),'f4')
    for name, items in tiles.items():
        centers = params[name]
        amplitude = sum(g*np.exp(-((abs(x)-cx)/a)**2-((y-cy)/b)**2) for cx,cy,a,b,g in centers)
        for i,(tex,med,d) in enumerate(items):
            w = amplitude
            if len(items)==2:
                fraction = .22+.56*smooth(-12,12,x)+.18*np.sin(.13*x+.17*y)
                w = w*(fraction if i else 1-fraction)
            elif len(items)!=1:
                raise ValueError('Choose one or two windows per region')
            keep = w>.001
            gain = w[keep,None]
            weight[keep] += w[keep]
            # A window near a lip crease or beard edge can have much higher
            # contrast than the surrounding complexion. Scale the detail only.
            strength = settings.get('regionStrength',{}).get(name,1.)
            detail[keep] += strength*gain*tile(tex,u[keep],v[keep])
            level[keep] += gain*med[:4]
            density[keep] += w[keep]*d
    denom = np.maximum(weight,.0001)
    return detail/denom[:,None],level/denom[:,None],density/denom, smooth(.02,.18,weight)


def shade(maps, sample, cfg, bank, meta, variant):
    rng = np.random.default_rng(variant['seed'])
    tiles = {}
    for key,stats in meta['patches'].items():
        region = key.rsplit('_',1)[0]
        patch = synthesize(bank,key,stats['size'],rng)
        tiles.setdefault(region,[]).append((patch,np.array(stats['median'][:4]),stats['darkPeaksPerSquareMm']))
    ppm = meta['pixelsPerMm']
    ix,points,frame = sample
    color,orm,normal = (maps[name].reshape(-1,4) for name in ('color','orm','normal'))
    base = color[ix,:3].astype('f4')/255
    x,y,z = points.T
    a,low,high,back = cfg['bounds']
    mask = smooth(a,a-11,abs(x))*smooth(low,low+12,y)*smooth(high,high-14,y)*smooth(back,back+24,z)
    mask *= smooth(.34,.68,base[:,0])*smooth(.035,.14,base[:,0]-base[:,2])
    for cx,cy,rx,ry in cfg.get('exclude',[]):
        mask *= smooth(.82,1.19,np.hypot((abs(x)-cx)/rx,(y-cy)/ry))
    detail,level,density,has = field(tiles,cfg['weights'],points,ppm,variant)
    mask *= has
    # Retain the target's macro tone. Limit regional color changes and strength
    # separately so high contrast features don't migrate between identities.
    t = mask[:,None]
    mean = np.median(np.array([s['median'][:3] for s in meta['patches'].values()]),0)
    chroma = level[:,:3]-mean
    lum = detail[:,:3] @ [.25,.6,.15]
    tint = np.array(variant['tint'])/255
    pigment = np.clip(.63*detail[:,:3]+.37*lum[:,None],-.066,.06)
    rgb = base+t*(tint+np.clip(chroma,-.065,.065)*.44+variant['pigment']*pigment)
    # Retain the previous low frequency lighting response and add the measured
    # regional finish and its correlated variation to the existing roughness.
    rough = orm[ix,1].astype('f4')/255
    gloss = np.clip(rough*.84+level[:,3]*.16+variant['roughness']+np.clip(detail[:,3]*5,-.085,.085),.26,.78)
    result = rough+mask*(gloss-rough)
    n = normal[ix,:3].astype('f4')/127.5-1
    slopes = np.einsum('nij,nj->ni',frame,detail[:,4:])
    relief = variant['relief']*(.74+.52*np.clip(density,0,.7))
    n[:,:2] += np.clip(slopes,-.065,.065)*t*relief[:,None]
    active = mask>.002
    if not active.any():
        raise ValueError('Target mask did not cover any texels')
    def byte(v):
        return np.rint(np.clip(v,0,1)*255).astype('u1')
    ids = ix[active]
    color[ids,:3] = byte(rgb[active])
    orm[ids,1] = byte(result[active])
    normal[ids,:3] = byte(unit(n[active])*.5+.5)
    return dict(texels=int(active.sum()),colorRms8bit=float(np.mean(((rgb-base)[active]*255)**2)**.5),
                roughnessBefore=float(rough[active].mean()),roughnessAfter=float(result[active].mean()))


def bake(target, config, profile, folder):
    config = json.loads(config.read_text(encoding='utf-8-sig'))
    names = [v['name'] for v in config['variants']]
    if not names or any(not n.isalnum() for n in names) or len(set(n.casefold() for n in names))!=len(names):
        raise ValueError('Provide distinct letters or digits for every variant name')
    for name in names:
        for suffix in ('.glb','.json'):
            if (folder/(name+suffix)).exists():
                raise FileExistsError(folder/(name+suffix))
    mesh = Surface(target,config['mesh'])
    textures = {name:mesh.read_map(name,folder) for name in mesh.views}
    size = textures['color'].shape[0]
    if any(tex.shape[:2]!=(size,size) for tex in textures.values()):
        raise ValueError('Target maps must be square at the same resolution')
    samples = raster(mesh,config,size)
    with np.load(profile,allow_pickle=False) as bank:
        meta = json.loads(str(bank['metadata']))
        if meta['version'] != 1:
            raise ValueError('Unknown skin profile')
        for variant in config['variants']:
            name = variant['name']
            maps = {k:val.copy() for k,val in textures.items()}
            stats = shade(maps,samples,config,bank,meta,variant)
            stats.update(variant=variant,source=mesh.digest,resolution=size)
            mesh.bake(folder/(name+'.glb'),maps)
            with (folder/(name+'.json')).open('x',encoding='utf8') as f:
                json.dump(stats,f,indent=2,allow_nan=False)
            print(name,stats,flush=True)


if __name__=='__main__':
    bake(*map(Path,sys.argv[sys.argv.index('--')+1:]))
