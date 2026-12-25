import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdtempSync,readdirSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {listenForReopen,reopenFolder,requestReopen} from '../server/reopen.mjs'

test('launcher requests stay with one installation and port',()=>{
 assert.notEqual(reopenFolder(47831,'a'),reopenFolder(47831,'b'))
 assert.notEqual(reopenFolder(47831,'a'),reopenFolder(47832,'a'))
 assert.equal(reopenFolder(47831,'A'),reopenFolder(47831,'a'))
})

test('each repeat launch opens once without exchanging links or leaving files',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'forma-reopen-test-'))
 const app=new EventEmitter()
 t.after(()=>{app.emit('close');rmdirSync(folder)})
 const opened=[]
 listenForReopen(app,owner=>opened.push(owner),folder)
 assert.deepEqual(await Promise.all([requestReopen(1,folder),requestReopen(1,folder)]),[true,true])
 assert.deepEqual(opened,[app,app])
 assert.deepEqual(readdirSync(folder),[])
 app.emit('close')
 assert.equal(await requestReopen(1,folder,100),false)
 assert.deepEqual(opened,[app,app])
 assert.deepEqual(readdirSync(folder),[])
 assert.equal(await requestReopen(1,join(folder,'unrelated')),false)
})
