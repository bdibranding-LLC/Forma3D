// Asks GitHub for the latest public release. The request carries nothing
// about this computer or its projects, and it is made only when the user has
// turned on Check for updates. That setting is separate from local-only mode.
import {readFileSync} from 'node:fs'

const LATEST='https://api.github.com/repos/bdibranding-LLC/Forma3D/releases/latest'
const RELEASES='https://github.com/bdibranding-LLC/Forma3D/releases/'
const DAY=24*60*60*1000
export const installed=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version

const parts=version=>/^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(version??''))?.slice(1).map(Number)
export function newerVersion(latest,current){
 const a=parts(latest),b=parts(current)
 if(!a||!b)return false
 for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i]
 return false
}

export function createUpdateCheck({fetcher=fetch,current=installed,now=Date.now}={}){
 let cached=null,running=null
 async function ask(){
  const response=await fetcher(LATEST,{redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Accept:'application/vnd.github+json','User-Agent':'Forma3D'}})
  if(!response.ok)throw Object.assign(Error('Could not reach GitHub to check for updates.'),{status:502})
  const release=await response.json()
  const latest=parts(release?.tag_name)?.join('.')
  // Only a link to this project's own releases is ever shown.
  const url=typeof release?.html_url==='string'&&release.html_url.startsWith(RELEASES)&&release.html_url.length<200?release.html_url:RELEASES+'latest'
  if(!latest)throw Object.assign(Error('GitHub returned no release version.'),{status:502})
  // A release that carries a signed manifest can be installed from the editor.
  const names=Array.isArray(release.assets)?release.assets.map(asset=>asset?.name):[]
  const install=['update.json','update.json.sig'].every(name=>names.includes(name))
  return {current,latest,newer:newerVersion(latest,current),url,checkedAt:now(),...(install?{install}:{})}
 }
 // The automatic check asks at most once a day. A manual check always asks.
 return async function check(preferences,manual=false){
  if(preferences.updateCheck!==true)throw Object.assign(Error('Turn on Check for updates in Settings first.'),{status:403})
  if(!manual&&cached&&now()-cached.checkedAt<DAY)return cached
  running??=ask().finally(()=>{running=null})
  return cached=await running
 }
}
