// Regenerate Forma's default browsing vocabulary independently of workspace overrides.
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {buildTags} from '../src/hair.js'
const file=name=>new URL('../public/hair/'+name+'.json',import.meta.url)
const read=name=>JSON.parse(readFileSync(file(name),'utf8'))
if(!existsSync(file('catalog'))){
 console.log('No local hair catalog. Building the import editor.')
 process.exit(0)
}
const {styles}=read('catalog'),measurements=read('measurements')
if(!styles.length||styles.some(s=>!measurements[s.root]?.tags.length))throw Error('Run the silhouette measurements before generating Forma tags.')
const rows=buildTags(styles,measurements)
writeFileSync(file('forma-tags'),JSON.stringify({version:1,styles:rows},null,2)+'\n')
console.log('Generated Forma tags for '+rows.length+' styles.')
