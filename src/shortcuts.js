// The one list of keyboard shortcuts, shown in the editor and tested against
// the guide in docs/keyboard.md.
export const shortcutGroups=[
 {en:'Anywhere',es:'En cualquier lugar',items:[
  {keys:['Ctrl+S'],en:'Save now',es:'Guardar ahora'},
  {keys:['Ctrl+Z'],en:'Undo',es:'Deshacer'},
  {keys:['Ctrl+Y','Ctrl+Shift+Z'],en:'Redo',es:'Rehacer'},
  {keys:['Esc'],en:'Close a dialog, menu or expanded view',es:'Cerrar un diálogo, menú o vista ampliada'},
  {keys:['?'],en:'Show this list',es:'Mostrar esta lista'},
  {keys:['Tab','Shift+Tab'],en:'Move to the next or previous control',es:'Ir al control siguiente o anterior'}]},
 {en:'3D view, when it has focus',es:'Vista 3D, cuando tiene el foco',items:[
  {keys:['←','→','↑','↓'],en:'Orbit',es:'Orbitar'},
  {keys:['Shift+←','Shift+→','Shift+↑','Shift+↓'],en:'Pan',es:'Desplazar'},
  {keys:['+','-'],en:'Zoom in and out',es:'Acercar y alejar'}]},
 {en:'Scenes',es:'Escenas',items:[
  {keys:['Delete'],en:'Remove the selected item',es:'Quitar el elemento seleccionado'},
  {keys:['Ctrl+D'],en:'Duplicate the selected item',es:'Duplicar el elemento seleccionado'}]},
 {en:'Project list',es:'Lista de proyectos',items:[
  {keys:['Enter'],en:'Open the project when the search leaves one',es:'Abrir el proyecto cuando la búsqueda deja uno'}]}]

// True for a plain "?" pressed outside a text field.
export function asksForShortcuts(event){
 if(event.key!=='?'||event.ctrlKey||event.metaKey||event.altKey||event.defaultPrevented)return false
 return !event.target?.closest?.('input,textarea,select,[contenteditable]')
}
