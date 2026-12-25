import {complexionRecord,noseRecord,featureRecord} from './portraitOptions.js'
import {bodyDefaults,filmDefaults} from './bodyOptions.js'

// Original adult characters. Each choice gets an independent, editable copy
// of ordinary body settings, including the face proportions.
const looks={
 Mira:{nose:{bridge:-.15,width:0,curve:-.23,projection:-.16,tip:.17,rotation:.26,wings:.09,nostrils:0,flare:.19,septum:.06},
  features:{opening:.43,tilt:.63,fold:.42,arch:.6,upper:.48,lower:.51,bow:.29,volume:.24},
  complexion:{seed:1967,undertone:.04,variation:.63,flush:.53,pores:.69,poreSize:.56,sheen:.45},
  height:1.68,build:.85,shoulders:.85,skin:'#D19977',shirt:'#7C3831',pants:'#1E202E',
  likeness:{jaw:.32,cheeks:.4,chin:-.55,chinWidth:.44,nose:.14,forehead:.39},head:'tapered',hair:'bob',hairColor:'#503125',eyes:'#65704B',outfit:'crew',
  film:{definition:.48,asymmetry:-.48,maturity:.19,freckles:.85,vascularity:.39,sweat:.12,
   strands:.99,flyaways:.6,lashes:.95,beard:'none'}},
 Elias:{nose:{bridge:.18,width:.17,curve:.12,projection:0,tip:.21,rotation:-.25,wings:.41,nostrils:.17,flare:.37,septum:.31},
  features:{opening:-.18,tilt:-.44,fold:.27,arch:-.33,upper:.16,lower:.28,bow:-.17,volume:.34},
  complexion:{seed:84265,undertone:-.05,variation:.62,flush:.4,pores:.73,poreSize:.63,sheen:.39},
  height:1.82,build:1.05,shoulders:1.02,skin:'#965838',shirt:'#223C42',pants:'#232529',
  likeness:{jaw:-.24,cheeks:-.19,chin:-.37,chinWidth:.02,nose:.16,forehead:.23},head:'oval',hair:'curls',hairColor:'#281C16',eyes:'#5F6850',outfit:'jacket',
  film:{definition:.91,asymmetry:.69,maturity:.49,freckles:.25,vascularity:.57,sweat:.19,
   strands:.98,flyaways:.54,lashes:.64,beard:'short'}},
 Nia:{nose:{bridge:-.48,width:.63,projection:-.23,curve:-.33,tip:.63,wings:.79,nostrils:.44,rotation:.16,flare:.64,septum:-.31},
  features:{opening:.15,tilt:.06,fold:-.51,arch:-.25,upper:.87,lower:.76,bow:.37,volume:.79},
  complexion:{seed:352019,undertone:.2,variation:.58,flush:.41,pores:.64,poreSize:.58,sheen:.34},
  height:1.72,build:.91,shoulders:.89,skin:'#5c382b',shirt:'#5A7275',pants:'#352B32',
  likeness:{jaw:.13,cheeks:.32,chin:-.29,chinWidth:.25,nose:.15,forehead:.25},head:'oval',hair:'curls',hairColor:'#231913',eyes:'#352622',outfit:'crew',
  film:{definition:.64,asymmetry:.57,maturity:.31,freckles:.45,vascularity:.42,sweat:.06,
   strands:1,flyaways:.72,lashes:.91,beard:'none'}},
 Rowan:{nose:{bridge:.22,width:-.31,projection:.23,curve:.57,tip:-.32,wings:-.45,nostrils:-.18,rotation:-.24,flare:.07,septum:.38},
  features:{opening:-.07,tilt:-.75,fold:.78,arch:.13,upper:-.24,lower:-.12,bow:-.62,volume:.17},
  complexion:{seed:9395,undertone:-.2,variation:.66,flush:.64,pores:.79,poreSize:.61,sheen:.32},
  height:1.86,build:1.12,shoulders:1.08,skin:'#DFAC8B',shirt:'#3E4145',pants:'#40373C',
  likeness:{jaw:-.08,cheeks:.08,chin:-.06,chinWidth:.04,nose:.12,forehead:.06},head:'square',hair:'crop',hairColor:'#573421',eyes:'#506570',outfit:'jacket',
  film:{definition:.8,asymmetry:-.67,maturity:.82,freckles:.76,vascularity:.68,sweat:.12,
   strands:.94,flyaways:.49,lashes:.57,beard:'none'}}
}
export const portraitNames=Object.freeze(Object.keys(looks))
export function portraitPerson(name){
 if(!portraitNames.includes(name))throw Error('Choose a listed portrait.')
 const {film,likeness,nose,features,complexion,...body}=looks[name]
 return {...bodyDefaults,detail:'portrait',...body,likeness:{...likeness},
  features:featureRecord(features),nose:noseRecord(nose),complexion:complexionRecord(complexion),film:{...filmDefaults,...film}}
}
