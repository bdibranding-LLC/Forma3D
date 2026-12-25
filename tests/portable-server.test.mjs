import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, mkdir, copyFile, readdir, rm, writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'

// Copy code only. A local catalog must never make these tests pass by accident.
async function checkout(t){
 // Resolve the installed npm dependencies from the parent of this
 // isolated copy, independent of the user's system temp directory.
 const dir=await mkdtemp(join(import.meta.dirname,'..','.forma-source-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await writeFile(join(dir,'package.json'),'{"type":"module"}')
 for(const folder of ['server','tools','src']){
  const base=new URL('../'+folder+'/',import.meta.url)
  await mkdir(join(dir,folder))
  const names=folder==='tools'?['write_tags.mjs','tracking_models.mjs']:(await readdir(base)).filter(name=>/\.m?js$/.test(name))
  await Promise.all(names.map(name=>copyFile(new URL(name,base),join(dir,folder,name))))
 }
 return dir
}

test('tag generation needs no library and never manufactures a local catalog',async t=>{
 const dir=await checkout(t)
 const generate=()=>spawnSync(process.execPath,['tools/write_tags.mjs'],{cwd:dir,encoding:'utf8'})
 const first=generate()
 assert.equal(first.status,0,first.stderr)
 assert.equal(existsSync(join(dir,'public')),false)
 // A partially installed library must not silently produce empty tags.
 await mkdir(join(dir,'public/hair'),{recursive:true})
 await writeFile(join(dir,'public/hair/catalog.json'),'{"styles":[{"root":"sample"}]}')
 assert.notEqual(generate().status,0)
 assert.equal(existsSync(join(dir,'public/hair/forma-tags.json')),false)
})

test('a source checkout starts without private data and reports only installed features',async t=>{
 const dir=await checkout(t)
 const {createApp}=await import(pathToFileURL(join(dir,'server/app.mjs')))
 async function health(){
  const server=createApp()
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  try{
   const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/health',{headers:server.access.editorHeaders()})
   assert.equal(response.status,200)
   return (await response.json()).assets
  }finally{server.close()}
 }
 assert.deepEqual(await health(),{template:false,hair:false,moves:false,reel:false})
 await mkdir(join(dir,'dist'))
 await writeFile(join(dir,'dist/studio-reel.mp4'),'fixture')
 assert.deepEqual(await health(),{template:false,hair:false,moves:false,reel:true})
})
