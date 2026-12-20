import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {serveStdio} from '@modelcontextprotocol/server/stdio'
import {createFormaMcp} from './mcp-tools.mjs'

function port(name,fallback){
 const value=process.env[name]??String(fallback)
 if(!/^[1-9]\d{0,4}$/.test(value)||Number(value)>65535)throw Error('Invalid '+name+'. Use a port from 1 to 65535.')
 return Number(value)
}

async function main(){
 const {values}=parseArgs({options:{http:{type:'boolean'},config:{type:'boolean'},'allow-writes':{type:'boolean'}}})
 const formaPort=port('FORMA_PORT',47831)
 if(values.config){
  if(values.http)throw Error('--config generates a stdio configuration. Omit --http.')
  const args=[fileURLToPath(import.meta.url)]
  if(values['allow-writes'])args.push('--allow-writes')
  const forma={command:process.execPath,args}
  if(formaPort!==47831)forma.env={FORMA_PORT:String(formaPort)}
  console.log(JSON.stringify({mcpServers:{forma}},null,2))
  return
 }
 const factory=()=>createFormaMcp(formaPort,values['allow-writes']===true)
 if(!values.http){
  // Keep stdout exclusively for the client's JSON-RPC messages.
  serveStdio(factory)
  return
 }
 const {createMcpHttpServer}=await import('./mcp-http.mjs')
 const httpPort=port('FORMA_MCP_PORT',47832)
 if(httpPort===formaPort)throw Error('Use different ports for Forma and MCP.')
 const supplied=process.env.FORMA_MCP_TOKEN
 if(supplied===undefined&&!process.stderr.isTTY)throw Error('Set FORMA_MCP_TOKEN when running HTTP without a terminal.')
 const token=supplied??randomBytes(32).toString('base64url')
 const server=createMcpHttpServer(factory,token)
 server.on('error',error=>{console.error(error.message);process.exitCode=1})
 server.listen(httpPort,'127.0.0.1',()=>{
  console.error('Forma MCP is listening at http://127.0.0.1:'+httpPort+'/mcp ('+(values['allow-writes']?'writes enabled':'read-only')+')')
  if(supplied===undefined)console.error('Private bearer token for this session\n'+token)
 })
}

main().catch(error=>{console.error(error.message);process.exitCode=1})
