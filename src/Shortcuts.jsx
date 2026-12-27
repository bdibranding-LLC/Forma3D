import {Modal} from './Panels'
import {usePreferences} from './preferences.jsx'
import {shortcutGroups} from './shortcuts.js'
import './shortcuts.css'

export default function Shortcuts({open}){
 const es=usePreferences().language==='es'
 return <Modal title={es?'Atajos de teclado':'Keyboard shortcuts'} open={open}>
  <div className="shortcuts">{shortcutGroups.map(group=><table key={group.en}>
   <caption>{es?group.es:group.en}</caption>
   <tbody>{group.items.map(item=><tr key={item.en}>
    <th scope="row">{es?item.es:item.en}</th>
    <td>{item.keys.map(key=><kbd key={key}>{key}</kbd>)}</td>
   </tr>)}</tbody>
  </table>)}
  <p>{es?'En Mac, usa Cmd en lugar de Ctrl.':'On a Mac, use Cmd in place of Ctrl.'}</p></div>
 </Modal>
}
