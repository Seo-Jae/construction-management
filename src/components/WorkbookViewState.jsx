import {createContext,useContext,useState} from 'react';

const WorkbookViewContext=createContext(null);

export function WorkbookViewProvider({children}){
  const [tab,setTab]=useState('홈');
  const [modes,setModes]=useState({});
  return <WorkbookViewContext.Provider value={{tab,setTab,modes,setModes}}>{children}</WorkbookViewContext.Provider>;
}

export function useWorkbookRibbonTab(){
  const shared=useContext(WorkbookViewContext);
  const local=useState('홈');
  return shared?[shared.tab,shared.setTab]:local;
}

export function useWorksheetViewMode(id){
  const shared=useContext(WorkbookViewContext);
  const local=useState('normal');
  return shared?[shared.modes[id]||'normal',mode=>shared.setModes(prev=>({...prev,[id]:mode}))]:local;
}
