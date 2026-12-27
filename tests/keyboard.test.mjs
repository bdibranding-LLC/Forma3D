import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PerspectiveCamera,Vector3} from 'three'
import {cameraKey} from '../src/cameraKeys.js'
import {asksForShortcuts,shortcutGroups} from '../src/shortcuts.js'
import {translator} from '../src/languages.js'

function rig(){
 const camera=new PerspectiveCamera(28,1,.01,100),target=new Vector3(0,1,0)
 camera.position.set(0,1,4);camera.lookAt(target);camera.updateMatrix()
 return {camera,target}
}
const near=(a,b,message)=>assert.ok(Math.abs(a-b)<1e-9,message+': '+a+' vs '+b)

test('arrow keys orbit the camera around its target at a fixed distance',()=>{
 const {camera,target}=rig()
 assert.equal(cameraKey(camera,target,{key:'ArrowLeft'}),true)
 near(camera.position.distanceTo(target),4,'distance')
 assert.ok(camera.position.x>0,'the camera moves right, so the model turns left')
 near(camera.position.y,1,'height')
 cameraKey(camera,target,{key:'ArrowRight'})
 near(camera.position.x,0,'back to the start')
 cameraKey(camera,target,{key:'ArrowUp'})
 assert.ok(camera.position.y>1,'up raises the camera')
 near(camera.position.distanceTo(target),4,'distance')
 assert.deepEqual(target.toArray(),[0,1,0])
})

test('orbit stops at the control limits and never flips over the top',()=>{
 const {camera,target}=rig()
 for(let i=0;i<40;i++)cameraKey(camera,target,{key:'ArrowUp'})
 assert.ok(camera.position.y>4.99&&Number.isFinite(camera.position.x))
 for(let i=0;i<40;i++)cameraKey(camera,target,{key:'ArrowDown'},{maxPolarAngle:Math.PI/2})
 near(camera.position.y,1,'held at the horizon')
})

test('plus and minus zoom within the distance limits',()=>{
 const {camera,target}=rig(),limits={minDistance:3,maxDistance:5}
 cameraKey(camera,target,{key:'+'})
 assert.ok(camera.position.distanceTo(target)<4)
 cameraKey(camera,target,{key:'='},limits)
 for(let i=0;i<9;i++)cameraKey(camera,target,{key:'+'},limits)
 near(camera.position.distanceTo(target),3,'nearest')
 for(let i=0;i<20;i++)cameraKey(camera,target,{key:'-'},limits)
 near(camera.position.distanceTo(target),5,'farthest')
})

test('Shift with an arrow pans the camera and its target together',()=>{
 const {camera,target}=rig()
 cameraKey(camera,target,{key:'ArrowRight',shiftKey:true})
 near(target.x,.24,'target')
 near(camera.position.x,.24,'camera')
 cameraKey(camera,target,{key:'ArrowUp',shiftKey:true})
 near(target.y,1.24,'target height')
 near(camera.position.distanceTo(target),4,'distance')
})

test('other keys and browser shortcuts are left alone',()=>{
 const {camera,target}=rig(),before=camera.position.toArray()
 for(const event of [{key:'a'},{key:'Tab'},{key:'ArrowLeft',ctrlKey:true},{key:'+',metaKey:true},{key:'ArrowUp',altKey:true}])
  assert.equal(cameraKey(camera,target,event),false)
 assert.deepEqual(camera.position.toArray(),before)
})

test('the question mark opens the list except while typing',()=>{
 const inside=answer=>({closest:()=>answer})
 assert.equal(asksForShortcuts({key:'?',target:inside(null)}),true)
 assert.equal(asksForShortcuts({key:'?'}),true)
 assert.equal(asksForShortcuts({key:'?',target:inside({})}),false,'typing in a field')
 assert.equal(asksForShortcuts({key:'?',ctrlKey:true,target:inside(null)}),false)
 assert.equal(asksForShortcuts({key:'?',defaultPrevented:true,target:inside(null)}),false)
 assert.equal(asksForShortcuts({key:'/',target:inside(null)}),false)
})

test('the keyboard guide lists exactly the shortcuts the editor shows',async()=>{
 const guide=await readFile('docs/keyboard.md','utf8')
 const listed=[...guide.matchAll(/^\| (?!Action|---)(.+?) \| (.+?) \|$/gm)].map(row=>row[1]+' = '+row[2])
 const shown=shortcutGroups.flatMap(group=>group.items.map(item=>item.en+' = '+item.keys.join(', ')))
 assert.deepEqual(listed,shown)
 for(const group of shortcutGroups){
  assert.ok(guide.includes('## '+group.en),group.en)
  for(const text of [group.en,...group.items.map(item=>item.en)])assert.notEqual(translator('es')(text),text,text+' has Spanish text')
  assert.ok(group.items.every(item=>item.keys.length),'every entry has keys')
 }
})
