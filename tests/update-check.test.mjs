import test from 'node:test'
import assert from 'node:assert/strict'
import {createUpdateCheck,newerVersion} from '../server/updates.mjs'

const online={localOnly:true,updateCheck:true},release=(tag,url='https://github.com/bdibranding-LLC/Forma3D/releases/tag/'+tag)=>({tag_name:tag,html_url:url})
function github(answer){
 const calls=[]
 return {calls,fetcher:async(url,options)=>{calls.push({url,options});const value=typeof answer==='function'?answer():answer
  return value instanceof Response?value:Response.json(value)}}
}

test('versions compare by number, and anything unexpected is not newer',()=>{
 assert.equal(newerVersion('1.3.0','1.2.0'),true)
 assert.equal(newerVersion('v1.10.0','1.9.9'),true)
 assert.equal(newerVersion('2.0.0','1.99.99'),true)
 assert.equal(newerVersion('1.2.0','1.2.0'),false)
 assert.equal(newerVersion('1.1.9','1.2.0'),false)
 for(const odd of ['latest','1.3','1.3.0-beta','',null,'1.3.0; rm'])assert.equal(newerVersion(odd,'1.2.0'),false,String(odd))
})

test('nothing contacts GitHub until the setting is on, whatever local-only mode says',async()=>{
 const {calls,fetcher}=github(release('v9.0.0')),check=createUpdateCheck({fetcher,current:'1.2.0'})
 for(const preferences of [{localOnly:false,updateCheck:false},{localOnly:true,updateCheck:false},{localOnly:false},{updateCheck:'yes'}])for(const manual of [false,true])
  await assert.rejects(check(preferences,manual),error=>error.status===403&&/Check for updates/.test(error.message))
 assert.equal(calls.length,0)
 // The setting alone is enough. Local-only mode governs generation, not this.
 assert.equal((await check({localOnly:true,updateCheck:true})).latest,'9.0.0')
 assert.equal(calls.length,1)
})

test('the request is anonymous and reports a newer release with a link to this project',async()=>{
 const {calls,fetcher}=github(release('v1.3.0')),check=createUpdateCheck({fetcher,current:'1.2.0',now:()=>5000})
 assert.deepEqual(await check(online),{current:'1.2.0',latest:'1.3.0',newer:true,
  url:'https://github.com/bdibranding-LLC/Forma3D/releases/tag/v1.3.0',checkedAt:5000})
 const [{url,options}]=calls
 assert.equal(url,'https://api.github.com/repos/bdibranding-LLC/Forma3D/releases/latest')
 assert.deepEqual(options.headers,{Accept:'application/vnd.github+json','User-Agent':'Forma3D'})
 assert.equal(options.redirect,'error')
 assert.equal(options.body,undefined)
 assert.equal((await createUpdateCheck({fetcher,current:'1.3.0'})(online)).newer,false)
})

test('the automatic check asks once a day and a manual check always asks',async()=>{
 let time=0
 const {calls,fetcher}=github(release('v1.3.0')),check=createUpdateCheck({fetcher,current:'1.2.0',now:()=>time})
 await check(online);await check(online)
 time=23*60*60*1000
 await check(online)
 assert.equal(calls.length,1)
 await check(online,true)
 assert.equal(calls.length,2)
 time+=25*60*60*1000
 await check(online)
 assert.equal(calls.length,3)
 await Promise.all([check(online,true),check(online,true)])
 assert.equal(calls.length,4,'checks made together share one request')
})

test('a link outside this project and a malformed answer are never passed on',async()=>{
 const foreign=createUpdateCheck({fetcher:github(release('v1.3.0','https://example.com/download.exe')).fetcher,current:'1.2.0'})
 assert.equal((await foreign(online)).url,'https://github.com/bdibranding-LLC/Forma3D/releases/latest')
 const lookalike=createUpdateCheck({fetcher:github(release('v1.3.0','https://github.com/bdibranding-LLC/Forma3D-fake/releases/tag/v1.3.0')).fetcher,current:'1.2.0'})
 assert.equal((await lookalike(online)).url,'https://github.com/bdibranding-LLC/Forma3D/releases/latest')
 for(const answer of [{tag_name:'nightly'},{},null,new Response('',{status:404}),new Response('',{status:403})])
  await assert.rejects(createUpdateCheck({fetcher:github(answer).fetcher,current:'1.2.0'})(online),error=>error.status===502)
 // A failed check is not remembered as a result.
 let fail=true
 const flaky=github(()=>fail?new Response('',{status:500}):release('v1.3.0')),check=createUpdateCheck({fetcher:flaky.fetcher,current:'1.2.0'})
 await assert.rejects(check(online))
 fail=false
 assert.equal((await check(online)).latest,'1.3.0')
})
