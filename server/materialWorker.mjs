import {parentPort,workerData} from 'node:worker_threads'
import {bakeMaterials} from '../src/materialBake.js'
const summary={baked:0,factor:0,skipped:0,scans:0}
const bytes=await bakeMaterials(workerData.bytes,{library:workerData.library,onMaterial({status,scan}){
 if(['factor','baked','skipped'].includes(status))summary[status]++
 if(status==='baked'&&scan)summary.scans++
}})
parentPort.postMessage({bytes,summary},[bytes.buffer])
