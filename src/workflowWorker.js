import {workflowArchive} from './workflowArchive.js'
import {bindWorkspace} from './workspaceSession.js'

self.onmessage=async({data})=>{
 bindWorkspace({scope:data.scope})
 try{
  const blob=await workflowArchive(data,progress=>self.postMessage({progress}))
  self.postMessage({blob})
 }catch(error){
  self.postMessage({error:true,assetName:error.assetName})
 }
}
