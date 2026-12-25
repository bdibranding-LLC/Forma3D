// File objects belong to this tab, never to the saved project. Capture the
// destination once so a later retry cannot follow a project or stage switch.
export function importBatch(project,files,kind){
 const {id,name,stage,mode}=project
 return {id,name,stage,mode,kind,rows:files.map(file=>({file}))}
}

// Cleanup review can open a dialog for each GLB. Process in selection order,
// release successful File handles, and identify replacement slots by index
// since two imported files can have the same name.
export async function runImportBatch(batch,add,replacement){
 const rows=[]
 for(const [index,row] of batch.rows.entries()){
  if(row.added||replacement&&replacement.index!==index){
   rows.push(row)
   continue
  }
  const file=replacement?.file??row.file
  try{
   await add(file)
   rows.push({name:file.name,added:true})
  }catch(error){
   rows.push({file,name:file.name,added:false,error:error?.message||String(error)})
  }
 }
 return {...batch,rows}
}
