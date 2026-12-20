import childProcess from 'node:child_process'
import {win32} from 'node:path'
import {blenderEnvironment} from './studio.mjs'

const dialogKinds=new Set(['blenderPath','projectPath','exportPath','libraryPath','handoffPath','trackingPath'])
let active=false
function fail(status,message){throw Object.assign(new Error(message),{status})}

// The script is fixed. The only input is an allowlisted setting key in the
// child environment. Keep paths out of shell command lines and shell output
// encodings, which may not round-trip non-ASCII Windows usernames.
const script=String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form
$owner.ShowInTaskbar = $false
$owner.Opacity = 0
$owner.TopMost = $true
$owner.StartPosition = 'CenterScreen'
$selected = ''
try {
    $file = $env:FORMA_PICKER -eq 'blenderPath'
    if ($file) {
        $dialog = New-Object System.Windows.Forms.OpenFileDialog
        $dialog.Title = 'Select Blender 5.2'
        $dialog.Filter = 'Blender application (blender.exe)|blender.exe'
        $dialog.InitialDirectory = $env:ProgramFiles
        $dialog.RestoreDirectory = $true
        $dialog.DereferenceLinks = $false
        $dialog.CheckFileExists = $false
        $dialog.CheckPathExists = $false
    } else {
        $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
        $dialog.RootFolder = [Environment+SpecialFolder]::MyComputer
        $dialog.Description = switch ($env:FORMA_PICKER) {
            'projectPath' { 'Choose a local workspace folder' }
            'exportPath' { 'Choose the local export folder' }
            'handoffPath' { 'Choose the local Studio handoff folder' }
            'libraryPath' { 'Choose the local asset library root' }
            'trackingPath' { 'Choose the local folder containing all three tracking models' }
        }
        $dialog.ShowNewFolderButton = $env:FORMA_PICKER -notin 'libraryPath','trackingPath'
    }
    $owner.Show()
    if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
        $selected = if ($file) { $dialog.FileName } else { $dialog.SelectedPath }
        if ($selected -notmatch '^[A-Za-z]:\\') { exit 2 }
        $drive = [IO.DriveInfo]::new($selected.Substring(0,3))
        if ($drive.DriveType -notin 'Fixed','Removable','Ram') { exit 2 }
    }
    [Console]::WriteLine([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($selected)))
} finally {
    if ($dialog) { $dialog.Dispose() }
    $owner.Dispose()
}
`

export async function chooseLocalPath(kind){
 if(!dialogKinds.has(kind))fail(400,'Choose a supported location.')
 if(process.platform!=='win32')fail(501,'Enter a local path manually on this operating system.')
 if(active)fail(409,'Finish the open location picker first.')
 const host=win32.join(process.env.SystemRoot||'C:/Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
 active=true
 try{
  const result=await new Promise((resolve,reject)=>{
   childProcess.execFile(host,['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',script],
    {windowsHide:true,timeout:120000,maxBuffer:16384,env:{...blenderEnvironment(),FORMA_PICKER:kind}},
    (error,output)=>error?reject(error):resolve(output))
  })
  const selected=Buffer.from(result.trim(),'base64').toString('utf16le')
  if(!selected&&!result.trim())return ''
  if(!/^[A-Za-z]:\\/.test(selected)||selected.length>1024||/[:\x00-\x1f]/.test(selected.slice(2))||
     (kind==='blenderPath'&&win32.basename(selected).toLowerCase()!=='blender.exe'))
   fail(400,'Choose a valid local path.')
  return selected
 }catch(error){
  if(error.status)throw error
  if(error.killed)fail(408,'Location picker timed out. Try again or enter the path manually.')
  if(error.code===2)fail(400,'Choose a folder or application on a local drive.')
  fail(503,'Could not open the Windows picker. Enter the path manually.')
 }finally{active=false}
}
