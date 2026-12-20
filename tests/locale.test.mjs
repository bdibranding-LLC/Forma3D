import test from 'node:test'
import assert from 'node:assert/strict'
import {steps} from '../src/model.js'
import {translator, bindAppearance} from '../src/locale.js'

test('switching language translates workflow labels without changing saved identifiers',()=>{
 const original=structuredClone(steps)
 const es=translator('es')
 const en=translator('en')
 assert.equal(es('Project settings'),'Configuración del proyecto')
 assert.equal(es('Saved locally'),'Guardado localmente')
 for(const label of ['Unsaved edits','Saving…','Retry save','Save now','Save conflict','Version history','Autosaves']){
  assert.notEqual(es(label),label)
  assert.equal(en(label),label)
 }
 for(const {title,hint,tasks} of steps){
  for(const text of [title,hint,...tasks]){
   assert.notEqual(es(text),text)
   assert.equal(en(text),text)
  }
 }
 assert.deepEqual(steps,original)
 assert.equal(es('toString'),'toString')
 assert.equal(translator('unknown')('Export'),'Export')
})

test('language placeholders preserve project names and ignore missing values',()=>{
 const es=translator('es')
 assert.equal(es('File added to {name}.',{name:'Untitled $& {name}'}),'Archivo añadido a Untitled $& {name}.')
 assert.equal(es('File added to {name}.'),'Archivo añadido a {name}.')
 assert.equal(es('Remove {name}',{name:'Export'}),'Quitar Export')
 assert.equal(translator('en')('Remove {name}',{name:'Save now'}),'Remove Save now')
})

test('system theme follows changes until leaving system mode',()=>{
 const media=new EventTarget()
 media.matches=true
 const root={dataset:{}}
 const release=bindAppearance(root,media,{theme:'system',language:'es'})
 assert.equal(root.lang,'es')
 assert.equal(root.dataset.theme,'light')
 media.matches=false
 media.dispatchEvent(new Event('change'))
 assert.equal(root.dataset.theme,'dark')
 release()
 bindAppearance(root,media,{theme:'dark',language:'en'})
 media.matches=true
 media.dispatchEvent(new Event('change'))
 assert.equal(root.dataset.theme,'dark')
 assert.equal(root.lang,'en')
 bindAppearance(root,media,{theme:'light',language:'en'})
 media.matches=false
 media.dispatchEvent(new Event('change'))
 assert.equal(root.dataset.theme,'light')
})
