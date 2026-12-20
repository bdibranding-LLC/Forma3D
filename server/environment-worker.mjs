import {workerData} from 'node:worker_threads'
import {writeFile} from 'node:fs/promises'
import {environmentGLB} from '../src/environmentExport.js'

// Three's binary exporter uses FileReader for Blob → ArrayBuffer. Supply that
// one operation only in this short-lived worker, leaving the server untouched.
globalThis.FileReader??=class {
 async readAsArrayBuffer(blob){
  this.result=await blob.arrayBuffer()
  this.onloadend()
 }
}
for(const {file,settings} of workerData){
 await writeFile(file,await environmentGLB(settings),{flag:'wx'})
}
