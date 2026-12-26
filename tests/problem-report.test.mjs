import test from 'node:test'
import assert from 'node:assert/strict'
import {clearErrors,graphicsInfo,noteError,problemReport,recentErrors,watchErrors,withoutPaths} from '../src/problemReport.js'

test('error messages lose folders, file paths and project ids but keep their wording',()=>{
 assert.equal(withoutPaths('Could not open C:\\Users\\sam\\Forma\\data\\assets\\head.glb for reading'),'Could not open [path] for reading')
 assert.equal(withoutPaths('ENOENT: "/Users/sam/Forma/head.glb"'),'ENOENT: "[path]"')
 assert.equal(withoutPaths('Project 3f2b8c1e-7a4d-4e2b-9c1f-0a1b2c3d4e5f is missing'),'Project [id] is missing')
 assert.equal(withoutPaths("Cannot read properties of null (reading 'length')"),"Cannot read properties of null (reading 'length')")
 assert.equal(withoutPaths('x'.repeat(900)).length,300)
})

test('the newest ten errors are kept and repeats are counted',()=>{
 clearErrors()
 noteError(new Error('First'),'script',1000)
 noteError(new Error('First'),'script',2000)
 noteError('',  'script',2500)
 for(let i=0;i<10;i++)noteError(new Error('Later '+i),'promise',3000+i)
 const kept=recentErrors()
 assert.equal(kept.length,10)
 assert.deepEqual([kept[0].message,kept.at(-1).message],['Later 0','Later 9'])
 clearErrors()
 noteError(new Error('Same'),'script',1)
 noteError(new Error('Same'),'script',9)
 assert.deepEqual(recentErrors(),[{at:9,source:'script',message:'Same',count:2}])
 clearErrors()
})

test('script errors and failed promises are recorded, cancelled work is not',()=>{
 clearErrors()
 const target=new EventTarget(),stop=watchErrors(target)
 target.dispatchEvent(Object.assign(new Event('error'),{error:new TypeError('Broken render')}))
 target.dispatchEvent(Object.assign(new Event('error'),{message:'Script error.'}))
 target.dispatchEvent(Object.assign(new Event('unhandledrejection'),{reason:new Error('Save failed')}))
 target.dispatchEvent(Object.assign(new Event('unhandledrejection'),{reason:Object.assign(new Error('Stopped'),{name:'AbortError'})}))
 stop()
 target.dispatchEvent(Object.assign(new Event('error'),{error:new Error('After close')}))
 assert.deepEqual(recentErrors().map(e=>[e.source,e.message]),[['script','Broken render'],['script','Script error.'],['promise','Save failed']])
 clearErrors()
})

test('graphics details come from a context that is released at once',()=>{
 let released=0
 const gl={RENDERER:1,MAX_TEXTURE_SIZE:2,getParameter:key=>key===9?'ANGLE (Vendor GPU)':key===2?16384:'WebKit WebGL',
  getExtension:name=>name==='WEBGL_debug_renderer_info'?{UNMASKED_RENDERER_WEBGL:9}:{loseContext(){released++}}}
 assert.deepEqual(graphicsInfo(()=>({getContext:()=>gl})),{renderer:'ANGLE (Vendor GPU)',maxTexture:16384})
 assert.equal(released,1)
 assert.deepEqual(graphicsInfo(()=>({getContext:()=>null})),{renderer:'WebGL 2 is unavailable'})
 assert.deepEqual(graphicsInfo(()=>{throw Error('No DOM')}),{renderer:'WebGL 2 is unavailable'})
})

test('the report lists the setup, the 3D view and recent errors without project content',()=>{
 const preferences={quality:'auto',fps:60,shadows:true,antialias:false,saveDelay:1000,localOnly:true,language:'en',
  projectPath:'C:\\Users\\sam\\Projects',libraryPath:'D:\\Library',device:'OPTIX:0123456789abcdef'}
 const project={name:'Secret hero',brief:'Private brief',mode:'scene',stage:6,files:[{name:'hero.glb'}],instances:[{name:'Hero'},{name:'Villain'}]}
 const text=problemReport({version:'1.2.0',build:'abc123',agent:'Edge 159',screen:{width:1600,height:900,ratio:1.5},
  graphics:{renderer:'ANGLE (Vendor GPU)',maxTexture:16384},preferences,health:{blender:true,assets:{template:true,reel:false,moves:true}},project,
  frames:{frames:120,fps:59.6,work:{median:1.44},interval:{max:21.26},width:1650,height:990,ratio:1.65,calls:241,triangles:7748540,geometries:50,textures:16},
  rebuilds:[30,34,36],errors:[{at:Date.UTC(2026,11,26,15,4,5),source:'script',message:'Broken render',count:3}],now:new Date(Date.UTC(2026,11,26,15,5))})
 assert.deepEqual(text.split('\n'),[
  'Forma3D 1.2.0 (abc123)',
  'Date: 2026-12-26 15:05 UTC',
  'Browser: Edge 159',
  'Window: 1600×900 at 1.5×',
  'Graphics: ANGLE (Vendor GPU), textures up to 16384',
  'Settings: detail auto, frame limit 60, shadows on, anti-aliasing off, save delay 1000 ms, local-only on, language en',
  'Blender: found. Installed libraries: template, moves',
  'Open project: scene, 1 files, 2 scene items',
  '3D view: 1650×990 (1.65×), 241 draw calls, 7,748,540 triangles, 50 geometries, 16 textures',
  'Recent frames: 60 FPS, 1.4 ms work per frame, slowest gap 21.3 ms, over 120 frames',
  'Body preview rebuilds: 3, 34 ms each',
  'Recent errors:',
  '  15:04:05 script: Broken render (×3)'])
 for(const secret of ['Secret','Private','hero.glb','Villain','Users','Library','OPTIX'])assert.ok(!text.includes(secret),secret)
})

test('a report with nothing measured still reads cleanly',()=>{
 const text=problemReport({version:'1.2.0',preferences:{quality:'low',fps:0,shadows:false,antialias:true,saveDelay:160,localOnly:false,language:'es'},
  frames:{frames:0,fps:0},project:{stage:3,files:[]},health:{blender:false,assets:{}},now:new Date(0)})
 assert.deepEqual(text.split('\n'),['Forma3D 1.2.0','Date: 1970-01-01 00:00 UTC',
  'Settings: detail low, frame limit off, shadows off, anti-aliasing on, save delay 160 ms, local-only off, language es',
  'Blender: not found. Installed libraries: none','Open project: character, stage 3, 0 files','3D view: no frame has been drawn','Recent errors: none'])
})
