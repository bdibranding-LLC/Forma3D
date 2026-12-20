import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {request} from 'node:http'
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client'
import {McpServer} from '@modelcontextprotocol/server'
import {createMcpHttpServer} from '../server/mcp-http.mjs'

async function fixture(t){
 const token=randomBytes(32).toString('hex')
 let calls=0
 const server=createMcpHttpServer(()=>{
  const mcp=new McpServer({name:'test-server',version:'1.0.0'})
  mcp.registerTool('greet',{description:'Return a test greeting.'},()=>{
   calls++
   return {content:[{type:'text',text:'Hello'}]}
  })
  return mcp
 },token)
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>new Promise(resolve=>{
  server.close(resolve)
  server.closeAllConnections()
 }))
 const url=new URL('http://127.0.0.1:'+server.address().port+'/mcp')
 return {url,authorization:'Bearer '+token,calls:()=>calls}
}

test('MCP HTTP authenticates an SDK client and serves tool discovery and calls',async t=>{
 const {url,authorization,calls}=await fixture(t)
 const client=new Client({name:'test-client',version:'1.0.0'})
 try{
  await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{authorization}}}))
  assert.deepEqual((await client.listTools()).tools.map(tool=>tool.name),['greet'])
  const result=await client.callTool({name:'greet',arguments:{}})
  assert.deepEqual(result.content,[{type:'text',text:'Hello'}])
  assert.equal(calls(),1)
 }finally{await client.close()}
})

// Use node:http because fetch may replace an explicitly supplied Host.
async function post(url,headers,message){
 const req=request(url,{method:'POST',headers:{
  'Content-Type':'application/json',Accept:'application/json, text/event-stream',...headers
 }})
 const response=once(req,'response')
 req.end(JSON.stringify({jsonrpc:'2.0',id:1,...message}))
 const [res]=await response
 let body=''
 res.setEncoding('utf8')
 for await(const chunk of res)body+=chunk
 return {status:res.statusCode,body}
}

test('MCP HTTP requires a configured token before listening',()=>{
 for(const token of [undefined,'','too-short','invalid token'.repeat(4)]){
  assert.throws(()=>createMcpHttpServer(()=>{},token),/FORMA_MCP_TOKEN/)
 }
})

test('MCP HTTP rejects invalid credentials, foreign hosts and origins, and unrelated routes',async t=>{
 const {url,authorization,calls}=await fixture(t)
 const call=(headers,target=url)=>post(target,headers,{method:'tools/call',params:{name:'greet',arguments:{}}})
 assert.equal((await call({})).status,401)
 assert.equal((await call({authorization:'Bearer wrong'})).status,401)
 assert.equal((await call({authorization:'Bearer '+randomBytes(32).toString('hex')})).status,401)
 assert.equal((await call({authorization,host:'example.invalid:'+url.port})).status,403)
 assert.equal((await call({authorization,origin:'https://example.invalid'})).status,403)
 assert.equal((await call({authorization},new URL('/api/workspace',url))).status,404)
 const get=await fetch(url,{headers:{authorization}})
 assert.equal(get.status,405)
 assert.equal(get.headers.get('allow'),'POST')
 assert.equal(calls(),0)
})

test('MCP HTTP supports clients using 2025 initialization',async t=>{
 const {url,authorization}=await fixture(t)
 const protocolVersion='2025-06-18'
 const {status,body}=await post(url,{authorization},{method:'initialize',params:{
  protocolVersion,capabilities:{},clientInfo:{name:'test-client',version:'1.0.0'}
 }})
 assert.equal(status,200,body)
 const response=JSON.parse(body.match(/^data: *(.*)$/m)?.[1]??body)
 assert.equal(response.result.protocolVersion,protocolVersion)
 assert.equal(response.result.serverInfo.name,'test-server')
})
