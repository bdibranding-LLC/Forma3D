import {createApp} from './app.mjs'
import {formaPort} from './runtime.mjs'
import {listenForReopen,openEditor} from './reopen.mjs'
const port=formaPort()
const app=createApp()
app.warm()
app.on('error',e=>{console.error(e.message);process.exitCode=1})
app.listen(port,'127.0.0.1',()=>{
 if(process.platform==='win32')listenForReopen(app,openEditor)
 const link=()=>console.log('Private one-time link (valid for two minutes)\n'+app.access.launchUrl())
 console.log('Forma3D is ready. Keep this terminal open. Press Enter for a new link.')
 link()
 if(process.stdin.isTTY)process.stdin.on('data',link)
})
