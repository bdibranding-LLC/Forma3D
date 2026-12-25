"""Fit a local distribution of skin color, normal detail and roughness from an open Blender scene."""
import hashlib
import json
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def surface_samples(cfg):
    mesh = bpy.data.objects[cfg['head']].data
    mesh.calc_loop_triangles()
    xyz = np.array([v.co[:] for v in mesh.vertices])[:, [0,2,1]] * [1000,1000,-1000]
    xyz[:,:2] -= cfg['origin']
    tri = [t for t in mesh.loop_triangles if t.material_index == cfg['slot']]
    faces = np.array([t.vertices[:] for t in tri])
    coords = np.array([item.uv[:] for item in mesh.uv_layers[cfg['uv']].data])
    uv = coords[np.array([t.loops[:] for t in tri])]
    tree = BVHTree.FromPolygons(xyz.tolist(), faces.tolist(), all_triangles=True)
    ppm = cfg['resolution']
    for key, windows in cfg['regions'].items():
        for i,(cx,cy,w,h) in enumerate(windows):
            rows,cols = round(h*ppm),round(w*ppm)
            if min(rows,cols)<12 or rows*cols>1000000:
                raise ValueError('Invalid patch size')
            v,u = np.mgrid[:rows,:cols]
            points = np.column_stack([cx+(u.ravel()+.5-cols/2)/ppm,cy-(v.ravel()+.5-rows/2)/ppm])
            indices = np.array([tree.ray_cast((x,y,1000.),(0,0,-1))[2] for x,y in points],dtype=object)
            if any(k is None for k in indices):
                raise ValueError(f'Place {key} window {i} inside material, missing {sum(k is None for k in indices)}/{len(indices)} samples')
            ids = indices.astype(int)
            surface = xyz[faces[ids]]
            q = uv[ids]
            edges = surface[:,1:,:2]-surface[:,:1,:2]
            weights = np.linalg.solve(edges.transpose(0,2,1),(points-surface[:,0,:2])[:,:,None])[:,:,0]
            delta = q[:,1:]-q[:,:1]
            pixel = q[:,0]+np.einsum('ni,nij->nj',weights,delta)
            # Blender's V axis points up. Rotate tangent detail into face-right and face-up coordinates.
            det = np.linalg.det(delta)
            if np.min(abs(det)) < 1e-13:
                raise ValueError('Collapsed texture patch')
            t = np.linalg.solve(delta, surface[:,1:]-surface[:,:1])
            direction = unit(t[:,0,:2])
            other = direction[:,::-1]*[-1,1]*np.sign(np.linalg.det(t[:,:,:2]))[:,None]
            yield key+'_'+str(i),(rows,cols),pixel,direction,other


def bilinear(pixels, uv):
    h,w = pixels.shape[:2]
    x,y = ((uv%1)*[w,h]-.5).T
    i,j = np.floor(x).astype(int),np.floor(y).astype(int)
    u,v = (x-i)[:,None],(y-j)[:,None]
    return ((pixels[j,i]*(1-u)+pixels[j,(i+1)%w]*u)*(1-v)
            +(pixels[(j+1)%h,i]*(1-u)+pixels[(j+1)%h,(i+1)%w]*u)*v)


def read_channels(cfg, samples):
    data, names = {}, {}
    coords = np.concatenate([s[2] for s in samples])
    for key, name in cfg['maps'].items():
        im = bpy.data.images[name]
        if not im.packed_file:
            raise ValueError('Expected a packed map in the reference scene')
        w,h = im.size
        names[key] = dict(width=w,height=h,sha256=hashlib.sha256(im.packed_file.data).hexdigest())
        a = np.empty((h,w,4),dtype='f4')
        im.pixels.foreach_get(a.ravel())
        data[key] = bilinear(a,coords)[:,:3]
        del a
    return data,names


def smooth(a, sigma):
    # Reflect borders before filtering, so opposite sides of the patch never touch.
    r = int(np.ceil(3*sigma))
    b = np.pad(a,((r,r),(r,r),(0,0)),mode='reflect')
    y = np.fft.fftfreq(len(b))[:,None]
    x = np.fft.rfftfreq(b.shape[1])[None,:]
    weights = np.exp(-2*np.pi**2*sigma**2*(x*x+y*y))
    return np.fft.irfft2(np.fft.rfft2(b,axes=(0,1))*weights[:,:,None],
                         s=b.shape[:2],axes=(0,1))[r:-r,r:-r]


def fit_patch(a, ppm):
    # Color is encoded sRGB, roughness and normals are linear.
    center = np.median(a,axis=(0,1))
    detail = a-smooth(a,ppm*1.6)
    lo,hi = np.quantile(detail,[.003,.997],axis=(0,1))
    detail = np.clip(detail,lo,hi)
    detail -= np.mean(detail,axis=(0,1))
    # Count prominent small dark extrema at a fixed physical scale. This is a
    # density proxy, not a count of anatomical pores in the reference.
    lum = detail[:,:,:3] @ [.25,.6,.15]
    fine = (smooth(lum[:,:,None],ppm*.08)-smooth(lum[:,:,None],ppm*.26))[:,:,0]
    peaks = fine < -max(.0035,1.65*fine.std())
    for dx,dy in [(0,1),(1,0),(1,1),(1,-1)]:
        for sign in (1,-1):
            peaks &= fine < np.roll(fine,(dx*sign,dy*sign),(0,1))
    density = float(peaks[2:-2,2:-2].mean()*ppm*ppm)
    # Store joint spectra with global phase removed, and empirical marginal
    # quantiles. Random phases synthesize fresh detail shared by all channels.
    spec = np.fft.rfft2(detail, axes=(0,1))
    ref = np.take_along_axis(spec,abs(spec).argmax(2)[:,:,None],axis=2)
    spec *= ref.conj()/np.maximum(abs(ref),1e-12)
    quantiles = np.quantile(detail,np.linspace(0,1,257),axis=(0,1))
    metrics = dict(size=list(a.shape[:2]),sampleCount=int(lum.size),median=center.tolist(),
                   detailStd=detail.std(axis=(0,1)).tolist(),darkPeaksPerSquareMm=density)
    return spec.astype('complex64'), quantiles.astype('f4'), metrics


def train(cfg):
    samples = list(surface_samples(cfg))
    fields, maps = read_channels(cfg,samples)
    report = dict(version=1,pixelsPerMm=cfg['resolution'],maps=maps,
                  channels=['red','green','blue','roughness','right','up'],patches={})
    bank = {}
    offset = 0
    for key,(h,w),_,tan,bit in samples:
        sl = slice(offset,offset+h*w)
        rgb = fields['color'][sl].copy()
        if 'original' in fields:
            # Retain the edited base, bringing back fine pigment at the original resolution.
            raw = fields['original'][sl].reshape(h,w,3)
            rgb += .63*(raw-smooth(raw,.38*cfg['resolution'])).reshape(-1,3)
        ts = fields['normal'][sl,:2]*2-1
        detail = ts[:,0:1]*tan+ts[:,1:2]*bit
        a = np.column_stack([rgb,fields['roughness'][sl,1],detail]).reshape(h,w,6)
        spec,quant,stats = fit_patch(a,cfg['resolution'])
        bank[key+'_spectrum'],bank[key+'_quantiles'] = spec,quant
        report['patches'][key] = stats
        print(key,h*w,np.round(stats['median'][:4],3),np.round(stats['detailStd'],4),round(stats['darkPeaksPerSquareMm'],2),flush=True)
        offset += h*w
    return report,bank


if __name__ == '__main__':
    config, dest = map(Path,sys.argv[sys.argv.index('--')+1:])
    report,bank = train(json.loads(config.read_text(encoding='utf-8-sig')))
    with dest.open('xb') as f:
        np.savez_compressed(f,metadata=json.dumps(report),**bank)
    with dest.with_suffix('.json').open('x',encoding='utf8') as f:
        json.dump(report,f,indent=2,allow_nan=False)
