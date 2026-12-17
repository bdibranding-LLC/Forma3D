import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Vector3} from 'three'
import {buildPiercingJob} from '../server/app.mjs'
import {changePiercing,earring,newPiercing,splitPiercing,stylesFor,validPiercing} from '../src/piercings.js'
import {buildPiercing} from '../src/piercingMesh.js'
import {applyItem,wardrobeItem} from '../src/wardrobe.js'
import {activeProject,editProject,timeline,travel} from '../src/versions.js'
import {character} from '../src/model.js'
import {readHeads} from './read-heads.mjs'

const styles=['round','princess','pave','disc','bezel','slim','huggie','cross']
const stones=['round','princess','pave','bezel']
const pair=(style,site='lobe')=>({...newPiercing(site,style),side:'both'})

test('ear designs follow the site, preserve user finishes and restore the original basic gemstone toggle',()=>{
  assert.deepEqual(stylesFor('lobe').filter(earring),styles)
  assert.deepEqual(stylesFor('helix').filter(earring),styles.slice(0,-1))
  assert.deepEqual(stylesFor('lip'),['stud','hoop','barbell','import'])
  const old={...pair('stud'),metal:'#19191d',stone:'#f7f9ff',gem:false,gauge:1.7}
  const drop=changePiercing(old,{style:'cross'})
  assert.equal(drop.drop,16)
  const band=changePiercing(drop,{site:'helix'})
  assert.equal(band.style,'huggie')
  assert.equal(band.size,12)
  assert(!('drop' in band))
  const gem=changePiercing(band,{style:'pave'})
  assert.equal(gem.size,4)
  const face=changePiercing(gem,{site:'nostril'})
  assert.equal(face.style,'stud')
  assert.equal(face.size,3)
  for(const field of ['id','side','gem','metal','stone','gauge'])assert.equal(face[field],old[field])
  assert.equal(changePiercing({...drop,size:18},{style:'slim'}).size,18)
})

test('cross dimensions survive splitting, looks, variations and the Blender job whitelist',()=>{
  const pin={...pair('cross'),drop:22.5}
  const p={...character('Brandon','brandon'),piercings:splitPiercing(pin)}
  p.piercings[0].drop=8
  assert.deepEqual(p.piercings.map(v=>v.drop),[8,22.5])
  const restored=applyItem(p,JSON.parse(JSON.stringify(wardrobeItem(p,'Pair'))))
  assert.deepEqual(restored.piercings,p.piercings)
  const variation=wardrobeItem(p,'Drop','piercing',pin)
  const extra=applyItem(p,variation).piercings.at(-1)
  assert.equal(extra.drop,22.5)
  assert.notEqual(extra.id,pin.id)
  const jobs=buildPiercingJob('',p.source,[{...pin,untrusted:123},{...pair('disc'),drop:20}])
  assert.deepEqual(jobs[0],pin)
  assert(!('drop' in jobs[1]))
  for(const update of [{drop:undefined},{drop:7.9},{drop:28.1},{drop:'14'},{site:'helix'},{size:25},{size:7.9}]){
    const bad={...pin,...update}
    assert(!validPiercing(bad))
    assert.throws(()=>buildPiercingJob('',p.source,[bad]))
  }
})

test('undo separates a cross length gesture from a hoop diameter change',()=>{
  const p={...character('Brandon','brandon'),piercings:[pair('cross')]}
  let db={current:p.id,projects:[p]}
  for(const patch of [{drop:18},{drop:19},{size:17}]){
    db=editProject(db,p.id,old=>({piercings:[changePiercing(old.piercings[0],patch)]}),1)
  }
  assert.equal(timeline(db).past.length,2)
  assert.equal(activeProject(travel(db)).piercings[0].drop,19)
  assert.deepEqual(activeProject(travel(travel(db))).piercings,p.piercings)
})

test('[library] mirrored earrings keep separate anchors, actual stone cuts and metal settings on both ears',()=>{
  const head=readHeads('a','previous').children[0]
  for(const site of ['lobe','helix'])for(const style of stylesFor(site).filter(earring)){
    const p={...pair(style,site),gem:false,metal:'#19191d',stone:'#f7f9ff'}
    const mounts=buildPiercing(p,{head}).children
    assert.deepEqual(mounts.map(m=>m.userData.anchor.side),['left','right'])
    for(const m of mounts){
      const gem=m.getObjectByName('Stone')
      assert.equal(!!gem,stones.includes(style))
      if(gem){
        assert.equal(gem.material.color.getHexString(),'f7f9ff')
        assert.equal(gem.geometry.attributes.gemPoint.count,gem.geometry.attributes.position.count)
        if(style==='pave')assert.equal(gem.geometry.attributes.position.count,9*8*6*3)
      }
      assert(m.getObjectByName('Post'))
      assert.equal(m.getObjectByName('Metal').material.color.getHexString(),'19191d')
      assert.equal(!!m.getObjectByName('Back'),site==='lobe'&&['round','princess','pave','disc','bezel'].includes(style),m.name+' '+style)
      for(const part of m.children){
        const {position,normal}=part.geometry.attributes
        assert(position.array.every(Number.isFinite))
        for(let i=0;i<normal.count;i++)
          assert(Math.abs(new Vector3().fromBufferAttribute(normal,i).length()-1)<.001)
      }
    }
  }
})

test('[library] a longer cross extends downwards on both ears without moving the hoop or anchor',()=>{
  const head=readHeads('a','previous').children[0]
  const piece=pair('cross')
  const mounts=drop=>buildPiercing({...piece,drop},{head}).children
  const short=mounts(8),long=mounts(28)
  for(let i=0;i<2;i++){
    const a=short[i],b=long[i]
    assert.deepEqual(a.userData.anchor,b.userData.anchor)
    assert.deepEqual(a.getObjectByName('Post').geometry.attributes.position.array,
                     b.getObjectByName('Post').geometry.attributes.position.array)
    const bounds=m=>new Box3().setFromObject(m,true)
    assert(bounds(a).min.y-bounds(b).min.y>.019)
    assert(Math.abs(bounds(a).max.y-bounds(b).max.y)<.00001)
  }
})

test('[library] helix settings clear the rolled rim and keep the post seated on both sides',()=>{
  const head=readHeads('a','previous').children[0]
  for(const style of ['round','princess','pave','disc','bezel']){
    for(const mount of buildPiercing(pair(style,'helix'),{head}).children){
      const extent=name=>{
        const part=mount.getObjectByName(name)
        part.geometry.computeBoundingBox()
        return part.geometry.boundingBox.clone().translate(part.position)
      }
      const body=extent('Metal'),post=extent('Post')
      assert(body.min.z>.00040,style)
      assert(post.min.z<-.00169)
      assert(post.max.z>body.min.z)
      // Pavé corner prongs stand just above the individual crowns.
      if(stones.includes(style))assert(extent('Stone').max.z>body.max.z-.00003)
    }
  }
})

test('[library] low profile disc backs keep the post tip inside the clasp and away from the sideburns',()=>{
  const head=readHeads('a','previous').children[0]
  for(const style of ['disc','bezel']){
    for(const mount of buildPiercing(pair(style),{head}).children){
      const back=mount.getObjectByName('Back')
      const axis=back.position.clone().normalize()
      const extent=part=>{
        const points=part.geometry.attributes.position
        const along=Array.from({length:points.count},(_,i)=>
          new Vector3().fromBufferAttribute(points,i).add(part.position).dot(axis))
        return [Math.min(...along),Math.max(...along)]
      }
      const [near,far]=extent(back),[,tip]=extent(mount.getObjectByName('Post'))
      assert(far-near<=.000901)
      assert(near<tip&&tip<far)
    }
  }
})
