// Meshy API v2 returns the task itself on creation and on subsequent reads.
const base='https://api.meshy.ai/openapi/v2'
const acceptsHost=host=>host==='assets.meshy.ai'
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id)
const unconfirmed='Meshy did not confirm the task. Check your Meshy dashboard before submitting again.'

// Never pass through provider messages, signed URLs, or fetch diagnostics.
function failure(status,code){
 if(status===401||code==='api_key_invalid')return 'Meshy rejected the API key. Check the key or create a new one.'
 if(code==='plan_upgrade_required')return 'Your Meshy plan does not include this operation.'
 if(status===402)return 'Check your Meshy credits and API key spending limit.'
 if(code==='ip_not_authorized')return 'Check the IP allowlist for your Meshy key.'
 if(typeof code==='string'&&code.startsWith('moderation_blocked'))return 'Meshy declined this image during content review.'
 if(status===403)return 'Meshy denied access. Check your key permissions and plan.'
 if(status===404)return 'Meshy could not find the task for this account. The result may have expired.'
 if(status===429)return 'Meshy reached a request or queue limit. Wait before trying again.'
 if([400,413,422].includes(status)||code==='input_file_invalid')return 'Meshy could not process this image. Check the file size and format.'
 return 'Meshy could not complete the request.'
}

async function request(key,path,fetcher,input){
 if(typeof key!=='string'||!/^[!-~]+$/.test(key))throw Error('Enter a valid Meshy API key.')
 const headers={Authorization:'Bearer '+key}
 if(input)headers['Content-Type']='application/json'
 let response,data
 try{
  response=await fetcher(base+path,{method:input?'POST':'GET',headers,redirect:'error',body:JSON.stringify(input)})
  data=await response.json()
 }catch{
  if(!response||response.ok)throw Error(input?unconfirmed:'Could not read a response from Meshy. Check the connection.')
 }
 if(!response.ok)throw Error(input&&response.status>=500?unconfirmed:failure(response.status,data?.code))
 return data
}

async function check(key,fetcher){
 const account=await request(key,'/balance',fetcher)
 if(!Number.isInteger(account?.balance))throw Error('Meshy did not return a valid account balance.')
 return true
}

async function submit(key,source,fetcher){
 const photos=Array.isArray(source)?source:[source]
 if(!photos.length||photos.length>4||photos.some(({image,mime})=>
  !Buffer.isBuffer(image)||!image.length||image.length>20*1024*1024||!['image/png','image/jpeg'].includes(mime)))
  throw Error('Choose a PNG or JPEG up to 20 MB for Meshy.')
 // Meshy treats the first photo as the front view and infers the other angles.
 const urls=photos.map(({image,mime})=>'data:'+mime+';base64,'+image.toString('base64'))
 const multi=urls.length>1
 const task=await request(key,multi?'/multi-image-to-3d':'/image-to-3d',fetcher,{
  ...(multi?{image_urls:urls}:{image_url:urls[0]}),
  ai_model:'meshy-7.5',should_texture:true,texture_model:'meshy-7',target_formats:['glb']
 })
 if(!validId(task?.id)||task.id===key)throw Error(unconfirmed)
 return task.id
}

async function poll(key,id,fetcher,imageCount=1){
 if(!validId(id))throw Error('Invalid Meshy task ID.')
 const task=await request(key,'/tasks/'+id,fetcher)
 const type=imageCount>1?'multi-image-to-3d':'image-to-3d'
 if(!task||task.id!==undefined&&task.id!==id||task.type!==undefined&&task.type!==type)
  throw Error('Meshy returned an unexpected task.')
 const progress=Number.isInteger(task.progress)?Math.max(0,Math.min(100,task.progress)):0
 switch(task.status){
  case 'PENDING':
  case 'IN_PROGRESS':return {status:'pending',progress}
  case 'CANCELED':return {status:'error',progress,error:'Meshy canceled this task.'}
  case 'FAILED':return {status:'error',progress,error:failure(null,task.task_error?.code)}
  case 'SUCCEEDED':{
   const url=task.output?.model_urls?.glb
   const parsed=typeof url==='string'&&URL.parse(url)
   if(!parsed||parsed.protocol!=='https:'||!acceptsHost(parsed.hostname)||parsed.port||parsed.username||parsed.password)
    return {status:'error',progress,error:'Meshy did not provide a valid GLB download.'}
   return {status:'done',progress:100,url}
  }
  default:throw Error('Meshy returned an unknown task status.')
 }
}

export const meshy={check,submit,poll,acceptsHost}
