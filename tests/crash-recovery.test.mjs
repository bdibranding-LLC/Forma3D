import test from 'node:test'
import assert from 'node:assert/strict'
import {errorReport,watchContext} from '../src/contextRecovery.js'

function harness(){
 const element=new EventTarget(),seen=[],timers=[]
 const stop=watchContext(element,{lost:()=>seen.push('lost'),restored:()=>seen.push('restored'),stalled:()=>seen.push('stalled'),wait:4000,
  timer:(run,ms)=>{const entry={run,ms,live:true};timers.push(entry);return entry},clear:entry=>{if(entry)entry.live=false}})
 const fire=name=>{const event=new Event(name,{cancelable:true});element.dispatchEvent(event);return event}
 const elapse=()=>{for(const entry of timers.splice(0))if(entry.live)entry.run()}
 return {seen,timers,stop,fire,elapse}
}

test('a lost context is allowed to return and the view is rebuilt when it does',()=>{
 const {seen,timers,fire,elapse}=harness()
 assert.equal(fire('webglcontextlost').defaultPrevented,true,'the browser restores only a context whose loss was handled')
 assert.deepEqual(seen,['lost'])
 assert.equal(timers[0].ms,4000)
 fire('webglcontextrestored')
 elapse()
 assert.deepEqual(seen,['lost','restored'],'a restored view is not reported as stalled')
})

test('a context that does not return offers a rebuild, and a second loss restarts the wait',()=>{
 const {seen,timers,fire,elapse}=harness()
 fire('webglcontextlost')
 fire('webglcontextlost')
 assert.deepEqual(timers.map(entry=>entry.live),[false,true])
 elapse()
 assert.deepEqual(seen,['lost','lost','stalled'])
 fire('webglcontextrestored')
 assert.equal(seen.at(-1),'restored','a late return still rebuilds the view')
})

test('a closed view stops listening and cancels its wait',()=>{
 const {seen,stop,fire,elapse}=harness()
 fire('webglcontextlost')
 stop()
 elapse()
 fire('webglcontextlost')
 fire('webglcontextrestored')
 assert.deepEqual(seen,['lost'])
})

test('error details name the version, error and location without project content',()=>{
 const error=new TypeError("Cannot read properties of null (reading 'length')")
 error.stack=String(error)+'\n'+Array.from({length:12},(_,i)=>'    at step'+i+' (http://127.0.0.1:47831/assets/index-abc.js:1:'+i+')').join('\n')
 const text=errorReport(error,{version:'1.2.0',agent:'Edge',where:'character 3D model',
  stack:'\n    at Rail\n    at main\n    at App\n'+'    at Extra\n'.repeat(10)})
 const lines=text.split('\n')
 assert.deepEqual(lines.slice(0,4),['Forma3D 1.2.0',"Error: Cannot read properties of null (reading 'length')",'Location: character 3D model','Browser: Edge'])
 assert.equal(lines.filter(line=>line.startsWith('  at step')).length,8,'the stack is trimmed')
 assert.equal(lines.filter(line=>/^  at (Rail|main|App|Extra)/.test(line)).length,6)
 assert.equal(errorReport('plain failure'),'Forma3D \nError: plain failure')
 assert.equal(errorReport(null,{version:'1.2.0'}),'Forma3D 1.2.0\nError: null')
})
