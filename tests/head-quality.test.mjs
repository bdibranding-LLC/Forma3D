import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bodyFile,poseOptions} from '../src/poses.js'

function model(pose){
  const bytes=readFileSync(new URL('../public'+bodyFile(pose),import.meta.url))
  const length=bytes.readUInt32LE(12)
  const doc=JSON.parse(bytes.subarray(20,20+length))
  const bare=doc.scenes.find(s=>s.name==='BareLip')
  assert.deepEqual(bare.nodes.map(i=>doc.nodes[i].name),['BareHead','BareMouth'])
  assert.ok(bare.nodes.every(i=>!doc.scenes[doc.scene].nodes.includes(i)))
  function mesh(name){
    const node=doc.nodes.find(n=>n.name===name)
    assert.ok(node,pose+' missing '+name)
    const part=doc.meshes[node.mesh].primitives[0]
    const xyz=attribute=>{
      const a=doc.accessors[part.attributes[attribute]]
      assert.equal(a.componentType,5126)
      assert.equal(a.type,'VEC3')
      const view=doc.bufferViews[a.bufferView]
      const offset=bytes.byteOffset+28+length+(view.byteOffset||0)+(a.byteOffset||0)
      const data=new Float32Array(bytes.buffer,offset,a.count*3)
      assert.ok(data.every(Number.isFinite),pose+' '+name+' invalid '+attribute)
      return data
    }
    return {points:xyz('POSITION'),normals:xyz('NORMAL'),faces:doc.accessors[part.indices].count/3}
  }
  return mesh
}

for(const [pose] of poseOptions){
  test(pose+' preserves the archived Meshy lip profile and shares the restored chin, jaw and crown across styles',()=>{
    const mesh=model(pose)
    for(const name of ['Head','BareHead']){
      const points=mesh(name).points
      for(const side of [-1,1]){
        let chin=Infinity,jaw=0,skull=0,lip=0
        for(let i=0;i<points.length;i+=3){
          const x=side*points[i],y=points[i+1],z=points[i+2]
          if(x<0)continue
          if(x<.015&&z>.086&&y>1.5)chin=Math.min(chin,y)
          if(y>1.575&&y<1.585&&z>.045)jaw=Math.max(jaw,x)
          if(y>1.699&&y<1.72)skull=Math.max(skull,x)
          if(y>1.586&&y<1.594&&x>.006&&x<.019)lip=Math.max(lip,z)
        }
        assert.ok(chin>1.531&&chin<1.5325,'chin height '+chin)
        assert.ok(jaw>.063&&jaw<.0645,'jaw half-width '+jaw)
        assert.ok(skull>.0735&&skull<.0765,'skull half-width '+skull)
        const expected=name==='Head' ? .1208 : .1159
        assert.ok(Math.abs(lip-expected)<.0005,name+' lip depth '+lip)
      }
    }
  })

  test(pose+' keeps the moustache ridge out of the bare face and the lining behind the lips',()=>{
    const mesh=model(pose)
    const face=mesh('BareHead').points,lining=mesh('BareMouth').points
    for(const side of [-1,1]){
      // The unedited scan protruded up to 121 mm under the moustache.
      let samples=0,front=0
      for(let i=0;i<face.length;i+=3){
        const x=side*face[i],y=face[i+1],z=face[i+2]
        if(x>.006&&x<.019&&y>1.586&&y<1.594&&z>.10){
          samples++
          front=Math.max(front,z)
          assert.ok(z<.117-.28*(x-.006),pose+' residual upper lip ridge')
        }
      }
      assert.ok(samples>35&&front>.112)
    }
    for(let i=0;i<lining.length;i+=3){
      const x=Math.abs(lining[i]),y=lining[i+1],z=lining[i+2]
      if(x<.019&&y>1.584&&y<1.594)
        assert.ok(z<.112-.012*x*x*1000,pose+' mouth lining shows above the lip')
    }
  })

  test(pose+' has consistent scalp and cheek shading, a fitted beard and an attached undercoat',()=>{
    const mesh=model(pose)
    const {points,normals,faces}=mesh('Head')
    assert.ok(faces>80000)
    const seams=new Map()
    let duplicates=0, cheek=0
    for(let i=0;i<points.length;i+=3){
      const x=points[i], y=points[i+1], z=points[i+2]
      if(y>1.70){
        const key=x+','+y+','+z
        const k=seams.get(key)
        if(k!==undefined){
          const dot=normals[i]*normals[k]+normals[i+1]*normals[k+1]+normals[i+2]*normals[k+2]
          assert.ok(dot>.999,pose+' sharp crown split '+key)
          duplicates++
        }
        seams.set(key,i)
      }
      // An almost collinear scan triangle used to flip downward in the rig.
      if(Math.hypot(x-.05153,y-1.61688,z-.08896)<.0001){
        assert.ok(normals[i+1]>-.35 && normals[i+2]>.55,pose+' inverted cheek normal')
        cheek++
      }
    }
    assert.ok(duplicates>30 && cheek>0)
    const beard=mesh('Beard'),under=mesh('BeardUndercoat')
    assert.ok(beard.faces>100000)
    assert.ok(under.faces>20000)
    let chin=0,left=0,right=0
    const cheeks=[0,0]
    for(let i=0;i<under.points.length;i+=3){
      const x=under.points[i],y=under.points[i+1],z=under.points[i+2]
      assert.ok(Math.abs(x)<.085 && y>1.49 && y<1.67 && z>.01 && z<.125)
      if(y<1.55 && Math.abs(x)<.025)chin++
      if(y>1.62 && x<-.065)right++
      if(y>1.62 && x>.065)left++
      if(Math.abs(x)>.033 && Math.abs(x)<.062 && y>1.578 && y<1.625 && z>.055)cheeks[Number(x>0)]++
    }
    assert.ok(Math.min(chin,left,right)>1000)
    assert.ok(Math.min(...cheeks)>2000,pose+' missing fine cheek fibers')
  })

  test(pose+' keeps the inner lids recessed and shades both lower lids and ear seams smoothly',()=>{
    const mesh=model(pose)
    const head=mesh('Head'),lining=mesh('InnerEyelids')
    for(const side of [-1,1]){
      // Check both inserts in head space. The far edge must meet the
      // globe on its nasal side and stay well behind the front of the eye.
      let near=Infinity,far=-Infinity,front=-Infinity
      for(let i=0;i<lining.points.length;i+=3){
        const x=side*lining.points[i],y=lining.points[i+1],z=lining.points[i+2]
        if(x<=0)continue
        assert.ok(y>1.635 && y<1.664 && z>.08 && z<.095)
        near=Math.min(near,x)
        far=Math.max(far,x)
        front=Math.max(front,z)
      }
      assert.ok(near<.01 && far>.021 && far<.026 && front>.092)
      const lower=[],ear=new Map()
      let splits=0
      for(let i=0;i<head.points.length;i+=3){
        const x=side*head.points[i],y=head.points[i+1],z=head.points[i+2]
        if(x>.023 && x<.04 && y>1.632 && y<1.641 && z>.093)lower.push(head.normals[i+2])
        if(x>.074 && y>1.61 && y<1.66 && Math.abs(z)<.018){
          const key=x+','+y+','+z,k=ear.get(key)
          if(k!==undefined){
            const n=head.normals
            assert.ok(n[i]*n[k]+n[i+1]*n[k+1]+n[i+2]*n[k+2]>.99,pose+' sharp outer ear seam')
            splits++
          }
          ear.set(key,i)
        }
      }
      assert.ok(ear.size>100 && splits>0)
      // Protect the curved strip just below the lashes from flipped facets.
      assert.ok(lower.length>200 && lower.filter(z=>z>.78).length>.90*lower.length)
    }
  })
}
