import {say} from './locale.js'
import React,{useEffect,useRef,useState} from 'react'
import {AlertCircle,Box,Check,ChevronRight,CircleCheck,Clock3,FolderOpen,HardDrive,Info,Layers,LoaderCircle,Monitor,PackageOpen,RefreshCw,RotateCcw,Save,Settings2,ShieldCheck,SlidersHorizontal,Trash2,X} from 'lucide-react'
import {api} from './storage'
import {languages,translator} from './locale.js'
import {usePreferences} from './preferences'
import {exportStem} from './exportName'
import {version} from '../package.json'
import companyMark from './bdibranding-symbol-offwhite.svg?no-inline'
import notices from '../THIRD_PARTY_NOTICES.md?raw'
import license from '../LICENSE?raw'
import {KeyRound} from 'lucide-react'
import ProviderKeys from './ProviderKeys.jsx'
import {Gamepad2,Clapperboard,Boxes,Hexagon} from 'lucide-react'
import {profileNames,fronts,frameRates} from './gameProfiles.js'
import TrackingSettings from './TrackingSettings.jsx'
import LocalMaterials from './LocalMaterials.jsx'
import CleanupSettings from './CleanupSettings.jsx'
import ReportProblem from './ReportProblem.jsx'
import {UpdateCheck,useRestartBlock} from './UpdateNotice.jsx'

const sections=[
 ['blender',Box,'Blender',['blenderPath','device']],
 ['storage',HardDrive,'Storage',['projectPath','exportPath']],
 ['save',Clock3,'Auto-save',['saveDelay','retention']],
 ['assets',Layers,'Assets',['libraryPath','trackingPath']],
 ['general',SlidersHorizontal,'General',['startup','language','theme']],
 ['graphics',Monitor,'Graphics',['quality','fps','shadows','antialias','frameStats','webgpu']],
 ['export',PackageOpen,'Export',['exportFormat','renderQuality','naming','prefix']],
 ['game',Gamepad2,'Game Development',['handoffPath','gameProfile','gameProfiles','cleanupProfiles']],
 ['privacy',ShieldCheck,'Privacy',['localOnly','integrations','updateCheck']],
 ['keys',KeyRound,'API keys',[]],
 ['about',Info,'About',[]]
]
const numeric=new Set(['retention','saveDelay','fps'])
const bytes=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':n>1023?Math.ceil(n/1024)+' KB':n+' B'

export default function AppSettings({close,projects,project,save,flush,loading,recovery,changed,initialTab='blender'}){
 const ref=useRef(),pane=useRef()
 const prefs=usePreferences()
 const [data,setData]=useState(null),[p,edit]=useState(prefs)
 const [tab,select]=useState(initialTab),[pending,busy]=useState(''),[error,warn]=useState('')
 const [probe,tested]=useState(null),[scan,scanned]=useState(null),[confirm,ask]=useState(false)
 const [notice,message]=useState('')
 const s=translator(p.language)
 const section=sections.find(item=>item[0]===tab)
 const dirty=data&&Object.keys(p).some(k=>p[k]!==data.preferences[k])
 const switching=data&&(p.projectPath!==data.preferences.projectPath||p.libraryPath!==data.preferences.libraryPath||!!scan)
 const locked=loading||pending||save==='Saving…'||save==='Retry save'||save==='Save conflict'
 useRestartBlock(!!(dirty||scan||pending))
 useEffect(()=>{
  let live=true
  const dialog=ref.current
  dialog.showModal()
  api('settings').then(result=>{
   if(!result.preferences?.cleanupProfiles)throw Error('Restart Forma3D to use the updated settings.')
   if(live){setData(result);edit(result.preferences)}
  }).catch(e=>{if(live)warn(say(e.message))})
  return ()=>{live=false;dialog.close()}
 },[])
 function go(key){
  if(pending)return
  select(key);warn('');ask(false);message('')
  if(pane.current)pane.current.scrollTop=0
 }
 function set(field,value){
  edit(old=>({...old,[field]:value,...(field==='blenderPath'&&value!==old.blenderPath?{device:'auto'}:{})}))
  if(field==='blenderPath')tested(null)
  if(field==='libraryPath')scanned(null)
  warn('');ask(false);message('')
 }
 async function run(key,fn){
  if(pending)return
  busy(key);warn('');message('')
  try{await fn()}catch(error){warn(say(error.message))}finally{busy('')}
 }
 function apply(){
  run('save',async()=>{
   const preferences={...p}
   for(const key of ['projectPath','exportPath','libraryPath','blenderPath','handoffPath','trackingPath'])preferences[key]=p[key].trim()
   changed(await api('settings','POST',{revision:data.revision,preferences,refreshLibrary:!!scan}))
  })
 }
 function reset(){
  for(const key of section[3])set(key,data.defaults[key])
 }
 function picker(field,label,choices,hint){
  return <label className="prefLine">
   <span><b>{label}</b>{hint&&<small>{hint}</small>}</span>
   <select name={field} aria-label={label} value={p[field]} onChange={e=>set(field,numeric.has(field)?+e.target.value:e.target.value)}>
    {field==='startup'&&!choices.some(([value])=>value===p.startup)&&
     <option disabled value={p.startup}>{s('Unavailable project')}</option>}
    {choices.map(([value,text])=><option key={value} value={value}>{text}</option>)}
   </select>
  </label>
 }
 function toggle(field,label,hint){
  return <label className="prefLine"><span><b>{label}</b><small>{hint}</small></span>
   <input type="checkbox" role="switch" aria-label={label} checked={p[field]} onChange={e=>set(field,e.target.checked)}/>
  </label>
 }
 function path(field,label,fallback){
  return <div className="prefPath">
   <label htmlFor={'setting-'+field}>{label}</label>
   <div>
    <input id={'setting-'+field} type="text" autoComplete="off" spellCheck={false} value={p[field]} placeholder={fallback}
      onChange={e=>set(field,e.target.value)} title={p[field]||fallback}/>
    {data.picker&&<button className="icon" title={s('Browse')} aria-label={s('Browse ')+label} onClick={()=>run(field,async()=>{
     const {path}=await api('settings/choose','POST',{kind:field})
     if(path)set(field,path)
    })}>{pending===field?<LoaderCircle className="spin"/>:<FolderOpen/>}</button>}
    {p[field]&&<button className="icon" onClick={()=>set(field,'')} title={s('Use default')} aria-label={s('Reset ')+label}><RotateCcw/></button>}
   </div>
  </div>
 }
 const spin=key=>pending===key?<LoaderCircle className="spin"/>:null
 function page(){
  const {paths,cache}=data
  switch(tab){
   case 'blender':{
    const devices=[['auto',s('Automatic')],['cpu','CPU'],...(probe?.devices||[]).map(d=>[d.id,d.name+' · '+d.backend])]
    const savedGPU=p.device===data.preferences.device&&data.gpuName
    if(!devices.some(([id])=>id===p.device))devices.push([p.device,savedGPU||p.device.split(':')[0]+' · '+s('Saved GPU')])
    const known=p.blenderPath===data.preferences.blenderPath
    return <>
     <p>{s('Choose how Forma3D builds scenes and renders images on this computer.')}</p>
     {path('blenderPath',s('Blender executable'),paths.defaultBlender)}
     {!!data.blenderInstallations?.length&&<div className="blenderDetected">
      <small>{s('Detected on this PC')}</small>
      {data.blenderInstallations.map(exe=><button type="button" key={exe} title={exe}
       aria-pressed={(p.blenderPath||paths.defaultBlender)===exe} onClick={()=>set('blenderPath',exe)}>
       <Box/><span>{exe}</span>{(p.blenderPath||paths.defaultBlender)===exe&&<Check/>}
      </button>)}
     </div>}
     <div className="probeRow">
      <button className="outline" onClick={()=>run('probe',async()=>{tested(null);tested(await api('settings/blender','POST',{path:p.blenderPath.trim()}))})}>
       {spin('probe')||<RefreshCw/>}{s('Test connection')}
      </button>
      {probe?<span role="status" className="positive"><CircleCheck/>Blender {probe.version}</span>:
       <small>{known&&data.blender?s('Installation detected'):s('Requires Blender 5.2')}</small>}
     </div>
     <h3>Cycles</h3>
     {picker('device',s('Render device'),devices,s('Used for PNG renders.'))}
     {probe&&!['auto','cpu'].includes(p.device)&&!probe.devices.some(d=>d.id===p.device)&&<small className="warning">{s('Saved GPU unavailable. Choose a different device.')}</small>}
     <small>{probe?(probe.devices.length?s('The same GPU can appear under multiple compute backends.'):s('No compatible GPU found. Choose CPU.')):
      s('Test the connection to list available GPUs. For portable Blender installations, set FORMA_BLENDER before starting the server.')}</small>
    </>
   }
   case 'storage':
    return <>
     {data.legacy&&<p className="warning">{s('This installation still uses the original folders. Close the editor and run Setup again to move them outside the app.')}</p>}
     <p>{s('Use local folders. Leave a path blank to use its default.')}</p>
     {path('projectPath',s('Project folder'),paths.defaultData)}
     <small>{s('Select an empty folder or a workspace with workspace.json. Switching folders leaves all current files where they are.')}</small>
     {path('exportPath',s('Export folder'),paths.defaultExports)}
     <small>{s('Blender scenes and PNG stills go here. ZIP downloads use your browser’s download folder.')}</small>
     <h3>{s('Job cache')}</h3>
     <div className="prefLine">
      <span><b>{bytes(cache.bytes)}</b><small>{cache.count} {s('finished job records')}</small></span>
      <button className="outline" disabled={!cache.count||p.projectPath!==data.preferences.projectPath} onClick={()=>{
       if(!confirm)return ask(true)
       run('clear',async()=>{
        const result=await api('settings/clear-cache','POST',{revision:data.revision})
        ask(false);setData({...data,cache:{count:0,bytes:0}})
        message(s('Cleared job records')+' · '+bytes(result.bytes))
       })
      }}>{spin('clear')||<Trash2/>}{confirm?s('Confirm clear'):s('Clear cache')}</button>
     </div>
     <small>{s('Only completed job descriptions in the active folder are removed. Projects, media, backups and exports stay on disk.')}</small>
    </>
   case 'save':
    return <>
     <p>{s('Edits are saved locally after you stop making changes. Press Ctrl+S to save immediately.')}</p>
     {picker('saveDelay',s('Save delay'),[[160,s('Immediate')],...[1,5,15,30].map(n=>[n*1000,n+' s'])])}
     {picker('retention',s('Backups to keep'),[5,10,30,60,100].map(n=>[n,String(n)]),s('Applies to the whole workspace.'))}
     {p.retention<data.preferences.retention&&<small className="warning">{s('Older autosaves beyond this limit will be removed on the next project save.')}</small>}
     <h3>{s('Recovery')}</h3>
     <p>{s('Review earlier saves of the current project before restoring one. Named versions are kept separately.')}</p>
     <div className="probeRow">
      <button className="outline" disabled={!recovery||dirty} onClick={recovery}><Clock3/>{s('Review autosaves')}</button>
      <button className="subtle" disabled={!recovery||save==='Retry save'||save==='Save conflict'} onClick={()=>run('flush',async()=>{await flush();message('flushed')})}>{spin('flush')||<Save/>}{s('Save now')}</button>
     </div>
     {dirty&&<small>{s('Save or cancel these changes before opening recovery.')}</small>}
    </>
   case 'assets':{
    const report=scan||(data.preferences.libraryPath===p.libraryPath?data.library:null)
    return <>
     <TrackingSettings {...{p,path,s,run,spin}}/>
     {path('libraryPath',s('Library folder'),paths.defaultLibrary)}
     <div className="probeRow"><button className="outline" onClick={()=>run('scan',async()=>{
      scanned(await api('settings/library','POST',{path:p.libraryPath.trim()}))
      message(s('Library checked. Save changes to reload it.'))
     })}>{spin('scan')||<RefreshCw/>}{s('Check library')}</button></div>
     <small>{s('Choose a local pack containing public/ and studio/. The studio template also needs the original editor calibration files.')}</small>
     {report&&<><h3>{s('Installed packages')}</h3>
      {Object.entries({template:s('Character template'),hair:s('Hair library'),moves:s('Motion clips'),reel:s('Studio reel')}).map(([key,label])=>
       <div className="packLine" key={key}><b>{label}</b>{report.assets[key]?<span className="positive"><Check/>{key==='hair'?report.styles+' '+s('styles'):s('Installed')}</span>:<span>{s('Not installed')}</span>}</div>)}
      {!!report.missing.length&&<details><summary>{s('Missing files and folders')} ({report.missing.length})</summary>
       <ul>{report.missing.map(item=><li key={item}>{item}</li>)}</ul></details>}
     </>}
    </>
   }
   case 'general':
    return <>
     <p>{s('These choices apply to this installation across all projects.')}</p>
     {picker('theme',s('Theme'),[['dark',s('Dark')],['light',s('Light')],['system',s('Use system')]])}
     {picker('language',s('Language'),Object.entries(languages).map(([code,{name}])=>[code,name]))}
     {picker('startup',s('Startup project'),[
      ['choose',s('Choose a project')],['last',s('Last active project')],
      ...projects.map(project=>[project.id,project.name])
     ],s('Choose from saved projects at launch, resume work or open a specific project.'))}
    </>
   case 'graphics':
    return <>
     <p>{s('Adjust the interactive viewport. Blender output uses separate render settings.')}</p>
     {picker('quality',s('Viewport quality'),[['auto',s('Automatic##feminine')],['low',s('Performance')],['high',s('High detail')]])}
     {picker('fps',s('Frame rate limit'),[[30,'30 FPS'],[60,'60 FPS'],[0,s('Uncapped')]])}
     {toggle('shadows',s('Shadows'),s('Show model shadows in the 3D view.'))}
     {toggle('antialias',s('Anti-aliasing'),s('Smooth edges on silhouettes and fine details.'))}
     {toggle('frameStats',s('Performance overlay'),s('Show frame rate, draw calls and resolution over the 3D view.'))}
     {toggle('webgpu',s('WebGPU (experimental)'),s('Draw the 3D views and previews with WebGPU when this computer supports it.'))}
    </>
   case 'game':{
    const id=p.gameProfile,profile=p.gameProfiles[id]
    const update=(key,value)=>set('gameProfiles',{...p.gameProfiles,[id]:{...profile,[key]:value}})
    const icons={unreal:Gamepad2,aio:Clapperboard,blender:Boxes,glb:Hexagon}
    const exportFolder=p.exportPath.trim()||paths.defaultExports
    return <>
     <p>{s('For the Stage, choose AIO Studio / Stage. Its Props importer accepts objects and environments. Walks and video takes need a character importer.')}</p>
     <div className="gameTargets" role="group" aria-label={s('Export profile')}>
      {Object.entries(profileNames).map(([key,label])=>{
       const Icon=icons[key]
       return <button type="button" key={key} aria-pressed={id===key} onClick={()=>set('gameProfile',key)}>
        <Icon/><span>{label}</span>{id===key&&<Check/>}
       </button>
      })}
     </div>
     {path('handoffPath',s('Studio handoff folder'),exportFolder+(exportFolder.includes('\\')?'\\':'/')+'Handoff')}
     <small>{s('Each export saves a main GLB, its .forma.json metadata and any extra files in a new local folder.')}</small>
     <LocalMaterials s={s}/>
     <CleanupSettings {...{p,set,s}}/>
     <h3>{s('Object settings')} · {profileNames[id]}</h3>
     <div className="gameOptions">
      <label>{s('Scale multiplier')}<input type="number" min="0.001" max="1000" step="any" value={profile.scale??''}
       onChange={e=>update('scale',e.target.value===''?null:e.target.valueAsNumber)}/></label>
      <label>{s('Front axis')}<select value={profile.front} onChange={e=>update('front',e.target.value)}>
       {fronts.map(value=><option key={value}>{value}</option>)}
      </select></label>
      <label>{s('Spin frame rate')}<select value={profile.fps} onChange={e=>update('fps',Number(e.target.value))}>
       {frameRates.map(n=><option value={n} key={n}>{n} FPS</option>)}
      </select></label>
     </div>
     <label className="prefLine">
      <span><b>{s('Include rotation loops')}</b><small>{s('Bake one full turn in six seconds for each spinning part.')}</small></span>
      <input type="checkbox" role="switch" aria-label={s('Include rotation loops')} checked={profile.includeSpin} onChange={e=>update('includeSpin',e.target.checked)}/>
     </label>
     <small className="gameNote">{s('GLB uses metres and +Y up. Export walks and video takes in their original rig with bone names, timing, root motion and facial shapes preserved.')}</small>
    </>
   }
   case 'export':
    return <>
     {picker('exportFormat',s('Default format'),[['blend',s('Blender scene')],['game',s('Game asset')],['png',s('PNG image')],['zip',s('Workflow ZIP')]])}
     {picker('renderQuality',s('PNG resolution'),[['preview','960 px'],['final','2400 px']],s('Length of the longest edge.'))}
     {picker('naming',s('Filename pattern'),[['character',s('Project first')],['date',s('Date first')],['custom',s('Custom prefix')]],
      s('Filenames use your local date and time.'))}
     {p.naming==='custom'&&<label className="prefPath">{s('Filename prefix')}<input maxLength={40} value={p.prefix} onChange={e=>set('prefix',e.target.value)}/></label>}
     <h3>{s('Example filename')}</h3>
     <code>{(p.exportFormat==='game'?['glb','forma.json']:[p.exportFormat]).map(ext=>
      exportStem('Scout',p,new Date('2026-01-08T12:00:00'))+(ext==='zip'?'-workflow.zip':'-a1b2c3d4.'+ext)).join('\n')}</code>
    </>
   case 'keys':
    return <>
     {toggle('localOnly',s('Local-only mode'),s('Block external generation and key checks.'))}
     <ProviderKeys s={s} localOnly={p.localOnly}/>
    </>
   case 'privacy':
    return <>
     <p>{s('Projects stay on this computer. The editor only listens on the loopback address.')}</p>
     {toggle('localOnly',s('Local-only mode'),s('Block generation, key checks and links to external services.'))}
     {toggle('updateCheck',s('Check for updates'),s('Ask GitHub once a day for the latest release. Nothing about your computer or projects is sent. An update is downloaded only when you choose Update and restart.'))}
     {picker('integrations',s('Local app access'),[['off',s('Blocked')],['read',s('Read only')],['enabled',s('Use client permissions')]])}
     <small>{s('Limits the optional Forma3D MCP bridge. A write-enabled client also needs explicit permission at startup. This setting never starts a connection.')}</small>
    </>
   case 'about':
    return <>
     <div className="brandCredit"><img src={companyMark} width="66" height="66" alt="bdibranding"/><div><strong>bdibranding LLC</strong><span>{s('Design and development')}</span></div></div>
     <div className="prefLine"><b>Forma3D</b><span>{s('Version')} {version}</span></div>
     <div className="prefLine"><b>{s('Build')}</b><span>{typeof __FORMA_BUILD__==='string'?__FORMA_BUILD__:'local'}</span></div>
     <p>{s('Local editor for characters, objects and scenes with Blender and game export tools.')}</p>
     <UpdateCheck s={s} save={save} loading={loading||pending} dirty={dirty||scan}/>
     <ReportProblem preferences={prefs} project={project} s={s}/>
     <small>{s('The bdibranding logo is excluded from the MIT license. All rights reserved.')}</small>
     <details><summary>{s('MIT license · Forma3D and Scout')}</summary><pre>{license}</pre></details>
     <details><summary>{s('Third-party licenses')}</summary><pre>{notices}</pre></details>
    </>
  }
 }
 return <dialog className="settingsSheet" ref={ref} aria-label={s('App settings')}
   onCancel={e=>{e.preventDefault();if(!pending)close()}}>
  <div className="settingsFrame">
   <div className="settingsTop"><Settings2/><h1>{s('Settings')}</h1>
    <button className="icon" aria-label={s('Close settings')} disabled={!!pending} onClick={close}><X/></button>
   </div>
   <div className="settingsBody">
    <div className="settingsNav" role="navigation" aria-label={s('Settings sections')}>
     {sections.map(([key,Icon,en])=><button key={key} aria-current={tab===key?'page':undefined} onClick={()=>go(key)}><Icon/>{s(en)}<ChevronRight/></button>)}
    </div>
    <div className="settingsPane" ref={pane}>
     <h2>{s(section[2])}</h2>
     {data?.issue&&<p className="warning">{data.issue}</p>}
     {data?<fieldset disabled={!!pending}>{page()}</fieldset>:!error&&<LoaderCircle className="spin"/>}
     {notice&&<small role="status" className={notice==='flushed'&&save!=='Saved locally'?'warning':'positive'}>{notice==='flushed'?translator(p.language)(save):notice}</small>}
    </div>
   </div>
   {error?<div className="prefMessage warning" role="alert"><AlertCircle/>{error}</div>:switching?<div className="prefMessage">{s('Saving will reload the editor. Existing files stay in their current folders.')}</div>:null}
   <div className="settingsBottom">
    {data&&section[3].length>0&&<button disabled={!!pending} className="prefReset" onClick={reset}><RotateCcw/>{s('Reset section')}</button>}
    <span className="spacer"/>
    <button className="outline" disabled={!!pending} onClick={close}>{s('Cancel')}</button>
    <button className="primary" disabled={(!dirty&&!data?.issue&&!scan)||!!locked} onClick={apply}>{spin('save')}{s('Save changes')}</button>
   </div>
  </div>
 </dialog>
}
