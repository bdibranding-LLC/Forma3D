import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, mkdir, rm, writeFile, symlink, realpath, copyFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, dirname, parse} from 'node:path'
import {pathToFileURL} from 'node:url'
import {blenderExecutable, testBlender} from '../server/studio.mjs'

async function fixture(t){
 const base=await realpath(await mkdtemp(join(tmpdir(),'forma-library-')))
 t.after(()=>rm(base,{recursive:true,force:true}))
 const root=join(base,'pack')
 const add=async (path,content='sample')=>{
  await mkdir(dirname(join(root,path)),{recursive:true})
  await writeFile(join(root,path),content)
 }
 await mkdir(root)
 const copy=join(base,'server','studio.mjs')
 await mkdir(dirname(copy))
 await copyFile(new URL('../server/studio.mjs',import.meta.url),copy)
 const {studioLibrary}=await import(pathToFileURL(copy))
 return {base,root,add,studioLibrary}
}

test('untrusted Blender paths cannot run shell commands, remote programs, or stand-in executables',async t=>{
 const {root,add}=await fixture(t)
 await add('blender.exe')
 await add('5.2/scripts/addons_core/cycles/__init__.py')
 await add('python313.dll')
 for(const path of ['blender.exe','//host/share/blender.exe','https://example.invalid/blender.exe',
     process.execPath,join(root,'blender.exe'),join(root,'blender.exe')+' --version']){
  assert.equal(blenderExecutable(path),null)
  await assert.rejects(testBlender(path),{status:400})
 }
})

test('an external library only exposes the supported data files, never its scripts or shell',async t=>{
 const {root,add,studioLibrary}=await fixture(t)
 for(const path of ['public/studio/motions.bin','public/studio/motions.json','public/moves.json',
                    'public/studio-reel.mp4','public/studio/private.json','public/hair/injected.js',
                    'public/index.html','studio/Brandon-Hair-v48/select_move.py'])await add(path)
 const library=studioLibrary(root)
 assert.deepEqual(library.assets,{template:false,hair:false,moves:true,reel:true})
 assert.equal(library.env.FORMA_LIBRARY,root)
 assert.ok(library.summary.missing.length)
 assert.equal(library.summary.missing.length,new Set(library.summary.missing).size)
 assert.equal(library.browserFile('/moves.json'),join(root,'public','moves.json'))
 assert.equal(library.browserFile('/studio/motions.bin'),join(root,'public','studio','motions.bin'))
 assert.equal(library.browserFile('/assets/index.js'),null)
 assert.equal(library.browserFile('/index.html'),null)
 for(const path of ['/studio/private.json','/studio/../index.html','/hair/injected.js',
                    '//studio/motions.bin','/studio\\motions.bin','/studio./motions.bin','/moves.json:stream',
                    '/hair/../server.mjs','/studio/Brandon-Hair-v48/select_move.py','/hair/catalog.json']){
  assert.throws(()=>library.browserFile(path),{status:404})
 }
})

test('a zero-length or broken asset does not count as installed',async t=>{
 const {root,add,studioLibrary}=await fixture(t)
 await add('dist/studio-reel.mp4','')
 const partial=studioLibrary(root)
 assert.equal(partial.assets.reel,false)
 assert.ok(partial.summary.missing.includes('dist/studio-reel.mp4'))
 await add('dist/studio-reel.mp4')
 assert.equal(studioLibrary(root).assets.reel,true)
})

test('a configured library cannot fall through to the default assets or follow a directory link',async t=>{
 const {root,base,add,studioLibrary}=await fixture(t)
 const outside=join(base,'elsewhere')
 await mkdir(outside)
 await writeFile(join(outside,'motions.bin'),'not part of the library')
 await add('public/studio-reel.mp4')
 try{
  await symlink(outside,join(root,'public','studio'),process.platform==='win32'?'junction':'dir')
 }catch(error){
  if(!['EPERM','EACCES'].includes(error.code))throw error
  t.diagnostic('This account cannot create a test junction. Checking missing paths and fallback isolation.')
 }
 const library=studioLibrary(root)
 assert.equal(library.assets.moves,false)
 assert.throws(()=>library.browserFile('/studio/motions.bin'),{status:404})
 assert.throws(()=>library.browserFile('/moves.json'),{status:404})
 for(const path of ['../private','//host/share','https://example.invalid','file:///foo',parse(root).root]){
  assert.throws(()=>studioLibrary(path),{status:400})
 }
 if(process.platform==='win32'){
  for(const path of [root+'.',root+' ',root+'\\..\\pack',root+'\\.',root+':stream']){
   assert.throws(()=>studioLibrary(path),{status:400})
  }
 }
})

test('hair mapping comes from the chosen library and only its catalogued ids can be streamed',async t=>{
 const {root,add,studioLibrary}=await fixture(t)
 const id='a000000000000001',other='a000000000000002'
 await add('public/hair/catalog.json',JSON.stringify({styles:[{root:id,id:2}]}))
 await add('public/hair/models/'+id+'.hair')
 await add('public/hair/models/'+other+'.hair')
 const chosen=studioLibrary(root)
 assert.equal(chosen.hairRoots.get(id),2)
 assert.equal(chosen.summary.styles,1)
 assert.equal(chosen.assets.hair,false)
 assert.equal(chosen.browserFile('/hair/models/'+id+'.hair'),join(root,'public/hair/models/'+id+'.hair'))
 assert.throws(()=>chosen.browserFile('/hair/models/'+other+'.hair'),{status:404})
 await add('public/hair/catalog.json','invalid')
 const broken=studioLibrary(root)
 assert.equal(broken.hairRoots.size,0)
 assert.equal(broken.assets.hair,false)
})

test('the app folder always serves its build, including the four built-in dense styles',async t=>{
 const {base,studioLibrary}=await fixture(t)
 await mkdir(join(base,'public'))
 await mkdir(join(base,'dist/hair/dense'),{recursive:true})
 for(let n=1;n<=5;n++)await writeFile(join(base,'dist/hair/dense/studio-'+n+'.hair'),'sample')
 for(const library of [studioLibrary(),studioLibrary(base)]){
  for(let n=1;n<=4;n++){
   const path='/hair/dense/studio-'+n+'.hair'
   assert.equal(library.browserFile(path),join(base,'dist',path))
  }
  assert.throws(()=>library.browserFile('/hair/dense/studio-5.hair'),{status:404})
 }
})

test('a hair package needs its scene, matching tags, each preview and its full-resolution pieces',async t=>{
 const {root,add,studioLibrary}=await fixture(t)
 const id='a000000000000001',piece='0000000000000002'
 const style={root:id,id,frame:'mr1',pieces:[piece]}
 const catalog=rows=>add('public/hair/catalog.json',JSON.stringify({styles:rows}))
 const tags=rows=>add('public/hair/forma-tags.json',JSON.stringify({styles:rows}))
 await catalog([style])
 await tags([{root:id,id,label:'Style',base:{family:'Short',types:[],tags:[],presentation:'Neutral',length:'Short'}}])
 await add('public/hair/scalp.json')
 await add('public/studio/poses.json')
 await add('public/hair/models/other.hair')
 await add('public/hair/portraits/other.jpg')
 const scene='studio/Brandon-Hair-v48/Brandon-hair-v48.blend'
 for(const path of ['public/hair/models/'+id+'.hair','public/hair/portraits/'+id+'.jpg','studio/hair/pieces/mr1-'+piece+'.npz',scene]){
  const partial=studioLibrary(root)
  assert.equal(partial.assets.hair,false)
  assert.ok(partial.summary.missing.includes(path))
  await add(path)
 }
 assert.equal(studioLibrary(root).assets.hair,true)
 await tags([{root:id,id}])
 assert.equal(studioLibrary(root).assets.hair,false)
 await tags([{root:piece}])
 assert.equal(studioLibrary(root).assets.hair,false)
 await catalog([style,style])
 assert.equal(studioLibrary(root).hairRoots.size,0)
})

test('the template needs the editor helpers and source files used by the exporter',async t=>{
 const {base,studioLibrary}=await fixture(t)
 async function add(path){
  const target=join(base,path)
  await mkdir(dirname(target),{recursive:true})
  await writeFile(target,'sample')
 }
 const scene='studio/Brandon-Hair-v48/Brandon-hair-v48.blend'
 await add(scene)
 const initial=studioLibrary()
 for(const path of initial.summary.missing.filter(name=>name.startsWith('dist/')))await add(path)
 assert.equal(studioLibrary().assets.template,false)
 for(const path of initial.summary.missing.filter(name=>name.startsWith('Editor: ')))await add(path.slice(8))
 const partial=studioLibrary()
 assert.equal(partial.assets.template,false)
 assert.ok(partial.summary.missing.includes('public/studio/garment-reference.bin'))
 for(const path of partial.summary.missing.filter(name=>name.startsWith('public/')))await add(path)
 assert.equal(studioLibrary().assets.template,true)
 await writeFile(join(base,scene),'')
 assert.equal(studioLibrary().assets.template,false)
})
