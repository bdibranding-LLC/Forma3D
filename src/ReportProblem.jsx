import {useEffect,useMemo,useState} from 'react'
import {frameStats} from './frameStats.js'
import {graphicsInfo,problemReport,recentErrors} from './problemReport.js'
import {api} from './storage'
import {version} from '../package.json'

const issues='https://github.com/bdibranding-LLC/Forma3D/issues/new'

export default function ReportProblem({preferences,project,s}){
 const [health,setHealth]=useState(null),[copied,setCopied]=useState(false)
 useEffect(()=>{
  let live=true
  api('health').then(result=>{if(live)setHealth(result)}).catch(()=>{})
  return()=>{live=false}
 },[])
 const graphics=useMemo(()=>graphicsInfo(),[])
 // Built when the panel opens, so the text shown is the text copied.
 const report=useMemo(()=>problemReport({version,build:typeof __FORMA_BUILD__==='string'?__FORMA_BUILD__:'local',agent:navigator.userAgent,
  screen:{width:innerWidth,height:innerHeight,ratio:devicePixelRatio},graphics,preferences,health,project,
  frames:frameStats.summary(),rebuilds:frameStats.timed('body rebuild'),errors:recentErrors()}),[health,graphics,preferences,project])
 async function copy(){
  try{await navigator.clipboard.writeText(report);setCopied(true)}catch{setCopied(false)}
 }
 return <section className="reportProblem" aria-label={s('Report a problem')}>
  <h3>{s('Report a problem')}</h3>
  <p>{s('Copy this summary into your report and describe what you were doing. Nothing is sent from here. It holds no project names, file names or folders.')}</p>
  <pre tabIndex={0} aria-label={s('Report summary')}>{report}</pre>
  <div className="reportActions">
   <button className="primary" onClick={copy}>{copied?s('Copied'):s('Copy report')}</button>
   <a className="outline" href={issues} target="_blank" rel="noreferrer">{s('Open an issue on GitHub')}</a>
  </div>
  <small>{s('Recent errors are kept only until this tab is closed.')}</small>
 </section>
}
