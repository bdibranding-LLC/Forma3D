import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {checkInstall,finishInstall} from '../tools/windows_upgrade.mjs'

const marker='.forma3d-managed',label='bdibranding LLC Forma3D Windows x64 '
const old={'dist/index.html':'v1','dist/assets/index-1234abcd.js':'old','dist/assets/site-ABCDEFGH.css':'styles'}
const next={'dist/index.html':'v2','dist/assets/index-9876abcd.js':'new'}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const manifest=files=>Object.fromEntries(Object.entries(files).map(([name,data])=>[name,digest(data)]))

function fixture(t){
 const temp=resolve('.temp')
 mkdirSync(temp,{recursive:true})
 const folder=mkdtempSync(join(temp,'upgrade-')),root=join(folder,'Forma3D with spaces')
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 function write(file,bytes){
  mkdirSync(dirname(join(root,file)),{recursive:true})
  writeFileSync(join(root,file),bytes)
 }
 function install(files,build){
  checkInstall(root,manifest(files))
  for(const [file,data] of Object.entries(files))write(file,data)
  return finishInstall(root,manifest(files),build)
 }
 return {root,write,install,read:file=>readFileSync(join(root,file),'utf8')}
}

test('installer inventory cleans exact old chunks only after a verified replacement',t=>{
 const {root,write,install,read}=fixture(t)
 assert.deepEqual(install(old,'a123456'),{removed:0,kept:0})
 assert.equal(read(marker).split('\r\n')[0],label+'a123456')
 const preserved={
  'dist/assets/site-ABCDEFGH.css':'edited','dist/assets/extra-ABCDE123.js':'old',
  'dist/assets/nested/index-1234abcd.js':'old','data/settings.json':'local preferences',
  'exports/model.glb':'local asset','../Forma3D with spaces User Data/data/workspace.json':'project',
  '../custom/assets/index-1234abcd.js':'old'
 }
 for(const [file,data] of Object.entries(preserved))write(file,data)
 const previous=read(marker)
 assert.throws(()=>finishInstall(root,manifest(next),'b123456'),/incomplete/)
 assert.equal(read(marker),previous)
 assert.equal(read('dist/assets/index-1234abcd.js'),'old')
 assert.deepEqual(install(next,'b123456'),{removed:1,kept:1})
 assert(!existsSync(join(root,'dist/assets/index-1234abcd.js')))
 for(const [file,data] of Object.entries({...next,...preserved}))assert.equal(read(file),data)
 assert.deepEqual(install(next,'b123456'),{removed:0,kept:0})
})

test('only the MediaPipe WASM runtime is eligible for installation and later removal',t=>{
 const {root,install}=fixture(t)
 const wasm='dist/assets/vision_wasm_module_internal-UfujEv7M.wasm'
 install({...old,[wasm]:'verified runtime'},'a123456')
 for(const name of ['unknown-12345678.wasm','pose_landmarker_lite-12345678.task'])
  assert.throws(()=>checkInstall(root,manifest({...next,['dist/assets/'+name]:'other'})),/Unexpected bundle name/)
 assert.deepEqual(install(next,'b123456'),{removed:3,kept:0})
 assert(!existsSync(join(root,wasm)))
})

test('both pre-inventory installers recognize exact shipped files but preserve edited and unknown files',t=>{
 for(const build of ['59b4908','e5c61c5']){
  const {root,write,install,read}=fixture(t)
  const mark='dist/assets/mark-DeDfAlcr.svg'
  write(marker,label+build)
  write(mark,readFileSync('src/mark.svg'))
  write('dist/assets/index-C1yU9x_x.js','locally changed')
  write('dist/assets/other-12345678.js','foreign')
  assert.deepEqual(install(next,'c123456'),{removed:1,kept:1})
  assert(!existsSync(join(root,mark)))
  assert.equal(read('dist/assets/index-C1yU9x_x.js'),'locally changed')
  assert.equal(read('dist/assets/other-12345678.js'),'foreign')
 }
})

test('unmanaged folders, conflicting bundle names, missing files and corrupted inventories fail closed',t=>{
 const {root,write,install,read}=fixture(t)
 write('other.txt','foreign')
 const check=()=>checkInstall(root,manifest(next))
 assert.throws(check,/other files/)
 write(marker,'a generic marker')
 assert.throws(check,/Unrecognized/)
 write(marker,label+'abc1234')
 install(old,'a123456')
 write('dist/assets/index-9876abcd.js','my source')
 assert.throws(check,/conflicts/)
 assert.equal(read('dist/assets/index-9876abcd.js'),'my source')
 write('dist/index.html','v2')
 assert.throws(()=>finishInstall(root,manifest(next),'b123456'),/incomplete/)
 write(marker,read(marker).replace('index-1234abcd.js','index-99999999.js'))
 assert.throws(check,/Damaged/)
 const tag=label+'a123456',bad=JSON.stringify({'../../index-1234abcd.js':digest('old')})
 write(marker,[tag,digest(tag+'\n'+bad),bad].join('\r\n'))
 assert.throws(check,/Invalid Forma3D asset inventory/)
 assert.equal(read('dist/assets/index-1234abcd.js'),'old')
})

test('cleanup never unlinks hard links or overwrites linked package targets',t=>{
 const {root,install,read}=fixture(t)
 install(old,'a123456')
 const before=join(root,'dist/assets/index-1234abcd.js')
 try{linkSync(before,join(root,'..','outside.js'))}catch(error){
  if(error.code==='EPERM'||error.code==='EACCES')return t.skip('No hard link privileges')
  throw error
 }
 assert.deepEqual(install(next,'b123456'),{removed:1,kept:1})
 assert.equal(read('dist/assets/index-1234abcd.js'),'old')
 linkSync(before,join(root,'dist/assets/site-ABCDEFGH.css'))
 assert.throws(()=>checkInstall(root,manifest(old)),/regular file/)
 assert.equal(read('../outside.js'),'old')
})

test('a junction cannot redirect setup or cleanup into another folder',t=>{
 const {root,write,read}=fixture(t)
 write(marker,label+'59b4908')
 const outside=join(root,'..','test assets')
 write('../test assets/mark-DeDfAlcr.svg',readFileSync('src/mark.svg'))
 write('dist/index.html','v2')
 try{symlinkSync(outside,join(root,'dist/assets'),'junction')}catch(error){
  if(error.code==='EPERM'||error.code==='EACCES')return t.skip('No directory link privileges')
  throw error
 }
 assert.throws(()=>checkInstall(root,manifest(next)),/link or file/)
 assert.throws(()=>finishInstall(root,manifest(next),'b123456'),/link or file/)
 assert.equal(read('../test assets/mark-DeDfAlcr.svg'),readFileSync('src/mark.svg','utf8'))
})

test('the 1.2.0 texture, sample model and upscaler weight bundles are accepted',t=>{
 const {root,install}=fixture(t)
 install(old,'a123456')
 const added={'dist/assets/fabric_leather_02_ao_2k-Bt4j4Kr_.jpg':'texture','dist/assets/Rock-07-BTmhvyVR.glb':'model','dist/assets/group1-shard1of1-Ab3dEf_9.bin':'weights'}
 checkInstall(root,manifest({...next,...added}))
 assert.throws(()=>checkInstall(root,manifest({...next,'dist/assets/clip-12345678.mp4':'video'})),/Unexpected bundle name/)
})
