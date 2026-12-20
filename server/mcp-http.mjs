import {createServer} from 'node:http'
import {timingSafeEqual} from 'node:crypto'
import {createMcpHandler} from '@modelcontextprotocol/server'
import {toNodeHandler} from '@modelcontextprotocol/node'

// Separate, opt-in endpoint. Never expose Forma's browser API through MCP.
export function createMcpHttpServer(factory,token){
 if(typeof token!=='string'||!/^[A-Za-z0-9._~-]{32,256}$/.test(token))
  throw Error('FORMA_MCP_TOKEN must be a random 32–256 character token using letters, digits, dots, underscores, tildes or hyphens.')
 const expected=Buffer.from('Bearer '+token)
 const handler=createMcpHandler(factory,{maxRequestBodySize:128*1024})
 const handle=toNodeHandler(handler)
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  const {host,origin,authorization}=req.headers
  const port=req.socket.localPort
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(host)||origin!==undefined&&origin!=='http://'+host)
   return res.writeHead(403).end()
  if(req.url!=='/mcp')return res.writeHead(404).end()
  const supplied=Buffer.from(authorization||'')
  if(expected.length!==supplied.length||!timingSafeEqual(expected,supplied))
   return res.writeHead(401,{'WWW-Authenticate':'Bearer'}).end()
  if(req.method!=='POST')return res.writeHead(405,{Allow:'POST'}).end()
  try{await handle(req,res)}
  catch{
   if(res.headersSent)res.destroy()
   else res.writeHead(500).end()
  }
 })
 server.on('close',()=>handler.close())
 return server
}
