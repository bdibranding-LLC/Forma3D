const base='https://openapi.tripo3d.ai/v3'
const model='v3.1-20260211'
const acceptsHost=host=>host==='cdn.tripo3d.ai'||host==='tripo-data.rg1.data.tripo3d.com'
const validId=id=>typeof id==='string'&&/^[a-z0-9_-]{1,128}$/i.test(id)
const uncertain='Tripo did not confirm the submission. Check your Tripo tasks before submitting again to avoid a second charge.'
function fail(message,status=502){throw Object.assign(Error(message),{status})}

// Never replay a generation request, echo provider errors or follow a redirect with a key.
async function request(key,fetcher,path,body){
 if(typeof key!=='string'||!/^[!-~]+$/.test(key))fail('Enter a valid Tripo API key.',400)
 const headers={Authorization:'Bearer '+key}
 if(typeof body==='string')headers['Content-Type']='application/json'
 const submitting=path.startsWith('/generation/')
 let response,payload
 try{
  response=await fetcher(base+path,{method:body?'POST':'GET',headers,body,redirect:'error'})
  payload=await response.json().catch(()=>null)
 }catch{
  fail(submitting?uncertain:'Could not reach Tripo. Check your connection.')
 }
 const code=payload?.code
 if(response.status===401||code===2||code===1002)fail('Tripo rejected the API key.',401)
 if(code===2010)fail('The Tripo account has insufficient funds for generation.',403)
 if(response.status===403)fail('Tripo denied access. Check the key permissions and balance.',403)
 if(response.status===429||code===1007||code===2000)fail('Tripo request limit reached. Try again later.',429)
 if(code===2008)fail('Tripo declined the reference image. Choose another image.',400)
 if(response.status===400)fail('Tripo rejected the request. Check your image and account settings.',400)
 if(!response.ok||code!==0||!payload.data||typeof payload.data!=='object')
  fail(submitting?uncertain:'Tripo returned an invalid response.')
 return payload.data
}

async function check(key,fetcher){
 const {balance}=await request(key,fetcher,'/account/balance')
 if(!Number.isFinite(balance))fail('Tripo did not confirm the account balance.')
 return true
}

async function upload(key,{image,mime},fetcher){
 const form=new FormData()
 form.append('file',new Blob([image],{type:mime}),mime==='image/png'?'reference.png':'reference.jpg')
 const {file_token:input}=await request(key,fetcher,'/files',form)
 if(typeof input!=='string'||!/^file_[a-z0-9_-]+$/i.test(input)&&!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input))
  fail('Tripo did not confirm the image upload.')
 return input
}

async function submit(key,source,fetcher){
 const photos=Array.isArray(source)?source:[source]
 if(!photos.length||photos.length>4||photos.some(({image,mime})=>
  !Buffer.isBuffer(image)||!image.length||image.length>20*1024**2||!['image/png','image/jpeg'].includes(mime)))
  fail('Choose a PNG or JPEG up to 20 MB for Tripo.',400)
 const multi=photos.length>1
 const body={model,texture:true,pbr:true}
 if(multi){
  body.inputs=[]
  for(const photo of photos)body.inputs.push({[photo.view]:await upload(key,photo,fetcher)})
 }else body.input=await upload(key,photos[0],fetcher)
 // The standard triangle mesh is a GLB. Quad mode would produce FBX.
 const path=multi?'/generation/multiview-to-model':'/generation/image-to-model'
 const {task_id:id}=await request(key,fetcher,path,JSON.stringify(body))
 if(!validId(id)||id===key)fail(uncertain)
 return id
}

async function poll(key,taskId,fetcher,imageCount=1){
 if(!validId(taskId))fail('Invalid Tripo task ID.',400)
 const task=await request(key,fetcher,'/tasks/'+taskId)
 const type=imageCount>1?'multiview_to_model':'image_to_model'
 if(task.task_id!==taskId||typeof task.status!=='string'||task.type!==undefined&&task.type!==type)
  fail('Tripo did not confirm this task.')
 const progress=Number.isInteger(task.progress)?Math.max(0,Math.min(task.progress,100)):0
 const error=message=>({status:'error',progress,error:message})
 if(task.files_expired||task.status==='expired')return error('The Tripo model has expired.')
 if(task.status==='cancelled')return error('The Tripo task was cancelled.')
 if(task.status==='banned'||task.error_code===2008)return error('Tripo declined the reference image.')
 if(task.status==='failed')return error('Tripo could not generate this model. Check the task in Tripo.')
 if(task.status!=='success')return {status:'pending',progress}
 const url=task.output?.model_url
 const link=typeof url==='string'?URL.parse(url):null
 if(link?.protocol!=='https:'||link.username||link.password||link.port||!acceptsHost(link.hostname))
  return error('Tripo did not provide a supported model download. Check the task in Tripo.')
 return {status:'done',progress:100,url}
}

export const tripo={check,submit,poll,acceptsHost}
