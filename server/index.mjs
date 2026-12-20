import {createApp} from './app.mjs'
const port=Number(process.env.FORMA_PORT||47831)
const app=createApp()
app.on('error',e=>{console.error(e.message);process.exitCode=1})
app.listen(port,'127.0.0.1',()=>console.log('Forma3D is ready at http://127.0.0.1:'+port))
