import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Client} from '@modelcontextprotocol/client'
import {InMemoryTransport} from '@modelcontextprotocol/server'
import {createFormaMcp} from '../server/mcp-tools.mjs'

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8')
const {version}=JSON.parse(await read('package.json'))

test('the lockfile and offline MCP handshake report the app release',async t=>{
 const lock=JSON.parse(await read('package-lock.json'))
 assert.equal(lock.version,version)
 assert.equal(lock.packages[''].version,version)
 const server=createFormaMcp(47831),client=new Client({name:'version-test',version:'0.0.1'})
 t.after(async()=>{await client.close();await server.close()})
 const [a,b]=InMemoryTransport.createLinkedPair()
 await server.connect(a)
 await client.connect(b)
 assert.equal(client.getServerVersion().version,version)
})

test('Windows installer and quick start share the release and preserve the existing seven-digit build marker',async()=>{
 assert.match(version,/^\d+\.\d+\.\d+$/)
 const build='ab124ef'
 const render=async file=>(await read('tools/'+file)).replaceAll('@VERSION@',version).replaceAll('@BUILD@',build)
 const script=await render('installer.nsi'),guide=await render('windows-start.txt')
 const filename='Forma3D-Setup-'+version+'-'+build+'-x64.exe'
 assert.ok(script.includes('OutFile "'+filename+'"'))
 assert.ok(guide.includes(filename))
 assert.ok(guide.includes('Version '+version+' and Build '+build))
 assert.ok(script.includes('VIProductVersion "'+version+'.0"'))
 for(const key of ['FileVersion','ProductVersion'])
  assert.ok(script.includes('VIAddVersionKey "'+key+'" "'+version+'.0"'))
 assert.ok(script.includes('"DisplayVersion" "'+version+' ('+build+')"'))
 assert.ok(script.includes('bdibranding LLC Forma3D Windows x64 '+build+'"'))
})
