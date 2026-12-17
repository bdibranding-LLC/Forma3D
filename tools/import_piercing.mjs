import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {buildPiercing} from '../src/piercingMesh.js'
import {parsePiercingMesh,mountImportedPiece} from '../src/piercingImport.js'

export async function buildImportedPiercing(recipe,surfaces){
  const data=await readFile(recipe.piercingFile)
  const geo=await parsePiercingMesh(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),
    extname(recipe.piercingFile).slice(1).toLowerCase())
  return mountImportedPiece(buildPiercing(recipe,surfaces),recipe,geo)
}
