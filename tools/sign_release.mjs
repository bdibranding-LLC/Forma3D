// Writes update.json and update.json.sig next to a packaged installer, so that
// installed copies can verify and install the release from the editor.
//   node tools/sign_release.mjs <Forma3D-Setup-…-x64.exe> <private-key.pem>
//   node tools/sign_release.mjs --new-key <private-key.pem>
// The private key stays outside the repository and is never published.
// Upload both files with the installer as assets of the GitHub release.
import {createHash,createPrivateKey,createPublicKey,generateKeyPairSync,sign} from 'node:crypto'
import {readFileSync,statSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,relative,resolve} from 'node:path'
import {readManifest,releaseKey} from '../server/updater.mjs'

const [first,second]=process.argv.slice(2)
const outside=path=>{
 const diff=relative(resolve(import.meta.dirname,'..'),resolve(path))
 if(!diff.startsWith('..')&&!/^[a-z]:/i.test(diff))throw Error('Keep the private key outside the Forma3D folder.')
 return resolve(path)
}
const publicText=key=>createPublicKey(key).export({format:'der',type:'spki'}).toString('base64')
try{
 if(!first||!second)throw Error('Pass the installer and the private key file.')
 if(first==='--new-key'){
  const {privateKey}=generateKeyPairSync('ed25519')
  // Never replace a key: installed copies trust only the matching public key.
  writeFileSync(outside(second),privateKey.export({format:'pem',type:'pkcs8'}),{flag:'wx'})
  console.log('Wrote a new private key to '+resolve(second))
  console.log('Public key for server/updater.mjs: '+publicText(privateKey))
 }else{
  const key=createPrivateKey(readFileSync(outside(second)))
  if(publicText(key)!==releaseKey)throw Error('This key does not match the public key in server/updater.mjs.')
  const file=basename(first),name=/^Forma3D-Setup-(\d+\.\d+\.\d+)-([a-f0-9]{7})-x64\.exe$/.exec(file)
  if(!name)throw Error('Expected an installer named Forma3D-Setup-<version>-<build>-x64.exe.')
  const manifest=Buffer.from(JSON.stringify({product:'Forma3D',platform:'win32-x64',version:name[1],build:name[2],file,
   size:statSync(first).size,sha256:createHash('sha256').update(readFileSync(first)).digest('hex')},null,1)+'\n')
  const signature=sign(null,manifest,key).toString('base64')
  // Check the result the way an installed copy will before writing anything.
  readManifest(manifest,signature,{current:'0.0.0'})
  writeFileSync(join(dirname(first),'update.json'),manifest)
  writeFileSync(join(dirname(first),'update.json.sig'),signature+'\n')
  console.log('Signed '+file+'. Publish update.json and update.json.sig with it.')
 }
}catch(error){console.error(error.message);process.exitCode=1}
