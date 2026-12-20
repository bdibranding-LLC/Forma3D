// Run from the repository root. Check the index even if a tracked file
// has since been added to .gitignore. No remote or network access is used.
import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
import {join,posix} from 'node:path'

const list=(...args)=>execFileSync('git',['ls-files','-z',...args],{encoding:'utf8'}).split('\0').filter(Boolean)
// Consult the repository rules even for previously tracked or force-added
// files. A developer's global Git excludes must not affect the release.
const ignored=list('--cached','--ignored','--exclude-from=.gitignore')
if(ignored.length)throw Error('Ignored files in Git: '+ignored.join(', '))
const tracked=new Set()
for(const entry of list('--stage')){
 const path=entry.slice(entry.indexOf('\t')+1)
 if(!/^100(?:644|755) [a-f0-9]+ 0\t/.test(entry))throw Error('Expected a regular, resolved file: '+path)
 tracked.add(path)
}
const blocked=[]
const allowedMedia=new Set(['src/mark.svg','src/bdibranding-symbol-offwhite.svg','examples/Scout.glb','examples/Scout.png'])
for(const path of tracked){
 if(/(?:^|\/)(?:backups|data|design|dist|exports|Forma?3D-Transfer|node_modules|public|studio|\.temp)\//i.test(path)||
    /(?:^|\/)\.env(?:\.|$)|\.(?:task|dpapi|blend\d*|dll|exe|pyd|pyc|pem|key)$/i.test(path)||
    (/\.(?:mp4|mp3|wav|webm|jpg|jpeg|png|webp|svg|glb|gltf|obj|bin|hair|npz|fbx|zip|bundle|uasset|umap)$/i.test(path)&&!allowedMedia.has(path))||
    (/\.json$/i.test(path)&&!['package.json','package-lock.json'].includes(path)))blocked.push(path)
}
if(blocked.length)throw Error('Review private or unapproved files in Git: '+blocked.join(', '))
for(const doc of [...tracked].filter(file=>file.endsWith('.md'))){
 const text=readFileSync(doc,'utf8')
 for(const [,href] of text.matchAll(/\]\(([^)\s]+)\)/g)){
  const path=href.split('#')[0]
  if(!path||/^[a-z]+:/i.test(path))continue
  const target=posix.join(posix.dirname(doc),decodeURIComponent(path))
  if(!tracked.has(target))throw Error(doc+' links to an untracked file: '+target)
 }
}
console.log('Checked',tracked.size,'indexed paths and local Markdown links.')

if(process.argv.includes('--build')){
 // A studio build can silently copy gigabytes of public/ into dist/.
 for(const entry of readdirSync('dist',{withFileTypes:true,recursive:true})){
  if(entry.isDirectory())continue
  const file=join(entry.parentPath,entry.name).replaceAll('\\','/')
  if(!entry.isFile()||!/^dist\/(?:index\.html|assets\/(?:[\w.-]+\.(?:js|css|woff2)|(?:bdibranding-symbol-offwhite|mark)-[\w-]+\.svg)|licenses\/mediapipe\/(?:LICENSE|NOTICE)\.txt)$/.test(file))
   throw Error('Unexpected file in the portable build: '+file)
 }
 for(const name of ['LICENSE.txt','NOTICE.txt']){
  const source=readFileSync(join('docs','mediapipe',name))
  const built=readFileSync(join('dist','licenses','mediapipe',name))
  if(!source.equals(built))throw Error('MediaPipe notice mismatch: '+name)
 }
 console.log('Checked portable output and bundled MediaPipe notices.')
}
