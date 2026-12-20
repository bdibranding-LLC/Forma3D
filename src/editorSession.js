const key='forma3d.editor'
let token

// The private link contains a short-lived grant in the fragment. Remove it
// before any API request. The returned credential lives in this tab only.
export async function openEditor(){
 const grant=new URLSearchParams(location.hash.slice(1)).get('open')
 if(grant!==null)history.replaceState(null,'',location.pathname)
 const saved=sessionStorage.getItem(key)
 for(const value of new Set([grant,saved])){
  if(!value)continue
  const response=await fetch('/api/session',{method:'POST',redirect:'error',cache:'no-store',
   headers:{Authorization:'Bearer '+value}})
  if(response.status===401)continue
  if(!response.ok)throw Error('Session unavailable')
  const data=await response.json()
  if(!/^[\w-]{43}$/.test(data.token))throw Error('Invalid session')
  token=data.token
  sessionStorage.setItem(key,token)
  return true
 }
 sessionStorage.removeItem(key)
 return false
}

export function editorHeaders(){
 return token?{Authorization:'Bearer '+token}:{}
}
