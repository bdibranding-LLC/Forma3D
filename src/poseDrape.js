// The packed scalp follows the skull. Below the collar, Blender also blends
// the original rest knots toward an upper-back anchor. Invert that blend in
// skull-rest space, then apply the editor pose's shoulder anchor. Only the
// worker's private copy is modified. Leave imports in their source pose.
function smooth(x) {
  const u = Math.min(1, Math.max(0, x))
  return u*u*(3-2*u)
}

// Match worker/groom_clearance.py in the neutral skull frame, before the
// dense worker builds tangents and shadow density. Each piece of a catalog
// groom has a distinct knot count. Guard by style and strand count as well
// so these corrections never run on another cut or an imported character.
function napeType(key, strands, knots) {
  if (key === '0c24d4d891bb88bc' && strands === 85382 && knots === 13) return 'loose'
  if (key === 'dd6c6f3a01eeb4f6' && strands === 101569) {
    if (knots === 10) return 'loose'
    if (knots === 15) return 'braid'
  }
  return null
}

export function adaptDrape(buffer, drape, key) {
  if (!drape || key === 'studio-4' || key === 'hair:studio-4') return buffer
  // Keep the decoder's validation and errors for invalid files.
  if (buffer.byteLength < 36) return buffer
  const header = new DataView(buffer)
  const n = header.getUint32(4,true), total = header.getUint32(8,true)
  if (header.getUint32(0) !== 0x46485232 || !n || total < n*2 ||
      total > 8000000 || buffer.byteLength !== 36+n*4+total*7) return buffer
  const ext = new Float32Array(buffer,12,6)
  const [x,y,z,sx,sy,sz] = ext
  if (![...ext].every(Number.isFinite) || Math.min(sx,sy,sz) <= 0 ||
      Math.max(sx,sy,sz) > .0001) return buffer
  const [u,v,w] = drape.rest
  // A conservative lower bound in rest coordinates avoids walking short cuts.
  const bounds = [x+65535*(w[0]<0?sx:0), y+65535*(w[1]<0?sy:0), z+65535*(w[2]<0?sz:0)]
  if (w[0]*bounds[0]+w[1]*bounds[1]+w[2]*bounds[2]+w[3] >= 1.593) return buffer
  const meta = new Uint8Array(buffer,36,n*4)
  const xyz = new Uint16Array(buffer,36+n*4,total*3)
  const out = new Float32Array(xyz.length)
  const [[a,b,c]] = drape.source, [[d,e,f]] = drape.target
  // Height change of the upper-back marker at (0, .06, 1.54).
  const lift=Math.min(1,Math.max(0,(f[1]*.06+f[2]*1.54+f[3])/.06))
  let lx=x, ly=y, lz=z, hx=x+sx*65535, hy=y+sy*65535, hz=z+sz*65535
  let index=0, moved=false
  for (let i=0;i<n;i++) {
    const count=meta[i*4]
    if (count<2 || index+3*count>xyz.length) return buffer
    const nape=napeType(key,n,count)
    let arc=0, px=0, py=0, pz=0
    for (let j=0;j<count;j++,index+=3) {
      let X=x+sx*xyz[index], Y=y+sy*xyz[index+1], Z=z+sz*xyz[index+2]
      const qx=u[0]*X+u[1]*Y+u[2]*Z+u[3]
      const qy=v[0]*X+v[1]*Y+v[2]*Z+v[3]
      const qz=w[0]*X+w[1]*Y+w[2]*Z+w[3]
      let rx=qx, ry=qy, rz=qz, weight=0
      if (j && qz<1.593) {
        // Match catalog_hair.drape_weights. Every root has weight zero. The
        // template's residual motion at frame 1 is below 0.03 mm.
        for (let step=0;step<12;step++) {
          const tx=rx-px, ty=ry-py, tz=rz-pz
          const falloff=arc>=.070?1:smooth((arc+Math.sqrt(tx*tx+ty*ty+tz*tz))/.070)
          weight=smooth((1.593-rz)/.157)*falloff
          const nx=qx-weight*(a[0]*rx+a[1]*ry+a[2]*rz+a[3])
          const ny=qy-weight*(b[0]*rx+b[1]*ry+b[2]*rz+b[3])
          const nz=qz-weight*(c[0]*rx+c[1]*ry+c[2]*rz+c[3])
          const diff=Math.abs(nx-rx)+Math.abs(ny-ry)+Math.abs(nz-rz)
          rx=nx; ry=ny; rz=nz
          if (diff<.000001) break
        }
      }
      if (j && (qz<1.593 || nape)) {
        // Preserve the original rest knot for the next shoulder weight.
        // Only the short free length continues to move with the back.
        const follow=nape ? .11*weight : weight
        let dx=rx-qx+follow*(d[0]*rx+d[1]*ry+d[2]*rz+d[3])
        let dy=ry-qy+follow*(e[0]*rx+e[1]*ry+e[2]*rz+e[3])
        let dz=rz-qz+follow*(f[0]*rx+f[1]*ry+f[2]*rz+f[3])
        if (nape) {
          const braid=nape==='braid'
          const free=braid ? 0 : smooth((1.635-rz)/.108)*smooth((ry-.012)/.020)
          const tx=rx+.007, ty=ry+.035*free, tz=rz+.060*free-1.655
          const radius=Math.hypot(tx,ty,tz*.92)
          const open=Math.max(0,radius-(braid ? .126 : .119))
          const tucked=Math.max(0,radius-(braid ? .106 : .094))
          const shift=.94*(open+(tucked-open)*lift)/Math.max(radius,1e-6)
          const amount=braid ? shift*smooth((ry-.035)/.04) : shift
          dx-=tx*amount
          dy+=.035*free-ty*amount
          dz+=.060*free-tz*amount
        }
        // Map just the delta back to the immutable root/hairline coordinates.
        X+=u[0]*dx+v[0]*dy+w[0]*dz
        Y+=u[1]*dx+v[1]*dy+w[1]*dz
        Z+=u[2]*dx+v[2]*dy+w[2]*dz
        lx=Math.min(lx,X); ly=Math.min(ly,Y); lz=Math.min(lz,Z)
        hx=Math.max(hx,X); hy=Math.max(hy,Y); hz=Math.max(hz,Z)
        moved=true
      }
      if (j && arc<.070) {
        const dx=rx-px, dy=ry-py, dz=rz-pz
        arc+=Math.sqrt(dx*dx+dy*dy+dz*dz)
      }
      px=rx; py=ry; pz=rz
      out[index]=X; out[index+1]=Y; out[index+2]=Z
    }
  }
  if (!moved || index!==xyz.length) return buffer
  // Widen the packed bounds only as needed for the new silhouette.
  ext.set([lx,ly,lz,(hx-lx)/65535,(hy-ly)/65535,(hz-lz)/65535])
  for(let i=0;i<xyz.length;i+=3){
    xyz[i]=Math.min(65535,Math.max(0,Math.round((out[i]-ext[0])/ext[3])))
    xyz[i+1]=Math.min(65535,Math.max(0,Math.round((out[i+1]-ext[1])/ext[4])))
    xyz[i+2]=Math.min(65535,Math.max(0,Math.round((out[i+2]-ext[2])/ext[5])))
  }
  return buffer
}
