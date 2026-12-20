import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'

test('Git allows reviewed source and sample files and keeps private work out of the release',t=>{
 const cwd=mkdtempSync(join(tmpdir(),'forma-ignore-'))
 t.after(()=>rmSync(cwd,{recursive:true,force:true}))
 const run=(cmd,args,input)=>execFileSync(cmd,args,{cwd,input,encoding:'utf8',stdio:'pipe'})
 const git=(...args)=>run('git',args)
 git('init','--quiet')
 copyFileSync('.gitignore',join(cwd,'.gitignore'))
 writeFileSync(join(cwd,'empty-excludes'),'')
 const share=['.gitignore','.github/workflows/ci.yml','GITHUB_CHECKLIST.md','package-lock.json',
  'src/NewView.jsx','src/view.css','src/core.js','server/provider-keys.mjs','tests/new.test.mjs',
  'tools/package_windows.mjs','worker/rig.py','blender/scene.py','docs/mediapipe/NOTICE.txt',
  'examples/Scout.glb','examples/Scout.png','src/mark.svg','src/bdibranding-symbol-offwhite.svg']
 const local=['.env','.env.local','.npmrc','Forma MCP.json','data/workspace.json','exports/Test.forma.json',
  'public/assets/model.glb','studio/inputs/scan.png','design/master.svg','backups/old.bundle','dist/assets/app.js',
  'node_modules/lib/index.js','tmp/scratch.js','.temp/notes.md','Forma3D-Transfer/Setup.exe',
  'examples/Walk.mp4','examples/Other.glb','src/pose_landmarker_lite.task','src/master.svg',
  'src/.token.js','src/config.local.js','src/nested/module.js','server/credentials.mjs','tools/secrets.py',
  'worker/rig.private.py','worker/calibration.json','tests/example.pfx','Game/Content/Room.uasset',
  'Game/Map.umap','Room.blend','Archive.zip','other/app.js','archive/README.md']
 const paths=[...share,...local]
 const ignored=run('git',['-c','core.excludesFile=empty-excludes','check-ignore','--no-index','-z','--stdin'],
  paths.join('\0')+'\0').split('\0').filter(Boolean)
 assert.deepEqual(ignored,local)
 const release=()=>run(process.execPath,[resolve('tools/check_release.mjs')])
 git('add','.gitignore')
 assert.match(release(),/Checked 1 indexed/)
 mkdirSync(join(cwd,'server'))
 writeFileSync(join(cwd,'server','credentials.mjs'),'// fixture')
 git('add','--force','server/credentials.mjs')
 assert.throws(release,/Ignored files in Git: server\/credentials\.mjs/)
 git('update-index','--force-remove','server/credentials.mjs')
 // Represent a link in this temporary index without requiring symlink privileges.
 const blob=git('rev-parse',':.gitignore').trim()
 git('update-index','--add','--cacheinfo','120000,'+blob+',server/link.mjs')
 assert.throws(release,/Expected a regular, resolved file: server\/link\.mjs/)
})
