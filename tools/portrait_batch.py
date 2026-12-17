"""Reproduce Forma's offline, full-density studio hairstyle reference plates.
Run blender/portrait_stage.py first, compile portrait_strands.cpp as x64 DLL
to qa/portraits, then run this with Blender's bundled Python (OpenImageIO).
"""
import os,sys,time,json,argparse,ctypes
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
import numpy as np
if os.name=='nt':
    dllroot=Path(sys.executable).resolve().parents[3]
    dllsearch=os.add_dll_directory(str(dllroot))
import OpenImageIO as oi
oi.attribute('threads',1)
app=Path(__file__).resolve().parents[1]
qa=app/'qa/portraits'
hair=app/'public/hair'
out=hair/'portraits'
out.mkdir(exist_ok=True,parents=True)
lib=ctypes.CDLL(str(qa/'portrait_strands.dll'))
render=lib.render_view
P=ctypes.c_void_p
I=ctypes.c_int
F=ctypes.c_float
render.argtypes=[ctypes.c_char_p,I,P,P,P,P,I,F,F]
render.restype=I
def load(i):
    r=oi.ImageInput.open(str(qa/f'base{i}.png'))
    rgb=np.ascontiguousarray(r.read_image(oi.UINT8)[:,:,:3])
    r.close()
    r=oi.ImageInput.open(str(qa/f'base{i}.exr'))
    assert r.seek_subimage(1,0) and r.spec().channelnames[0].endswith('.Depth.Z')
    depth=np.ascontiguousarray(r.read_image(oi.FLOAT)[:,:,0])
    r.close()
    assert rgb.shape==(1536,1536,3) and depth.shape==(1536,1536)
    cam=np.array(json.loads((qa/f'camera{i}.json').read_text()),'f4')
    return (cam,rgb,depth)
base=[load(i) for i in range(3)]
def make(root):
    src=hair/'dense'/(root+'.hair')
    dest=out/(root+'.jpg')
    if args.resume and dest.is_file():return root,None
    raw=src.read_bytes()
    image=np.empty((384,1152,3),'u1')
    for i,(camera,col,z) in enumerate(base):
        code=render(raw,len(raw),camera.ctypes.data,col.ctypes.data,z.ctypes.data,image.ctypes.data+i*384*3,1152*3,args.bias,args.gain)
        if code<=0:raise ValueError((root,i,code))
    tmp=dest.with_suffix('.part.jpg')
    file=oi.ImageOutput.create(str(tmp))
    spec=oi.ImageSpec(1152,384,3,oi.UINT8)
    spec.attribute('CompressionQuality',92)
    assert file.open(str(tmp),spec)
    assert file.write_image(image)
    assert file.close()
    tmp.replace(dest)
    return root,dest.stat().st_size
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--only',nargs='+')
    parser.add_argument('--threads',type=int,default=4)
    parser.add_argument('--bias',type=float,default=.0011)
    parser.add_argument('--gain',type=float,default=1.36)
    parser.add_argument('--resume',action='store_true')
    args=parser.parse_args()
    roots=args.only or [s['root'] for s in json.loads((hair/'catalog.json').read_text())['styles']]
    start=time.monotonic()
    with ThreadPoolExecutor(max_workers=args.threads) as pool:
        futures=[pool.submit(make,x) for x in roots]
        for i,f in enumerate(as_completed(futures),1):
            root,sz=f.result()
            if i%25==0 or i<8 or i==len(roots):print(i,len(roots),root,sz,round(time.monotonic()-start,2),flush=True)
