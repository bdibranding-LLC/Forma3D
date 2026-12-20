import {createApp} from './app.mjs'
import {formaPort} from './runtime.mjs'
const port=formaPort()
const app=createApp()
app.on('error',e=>{console.error(e.message);process.exitCode=1})
app.listen(port,'127.0.0.1',()=>console.log('Forma3D is ready at http://127.0.0.1:'+port))
