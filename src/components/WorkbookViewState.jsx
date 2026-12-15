import {createContext,useContext,useMemo,useState} from 'react';

const WorkbookViewContext=createContext(null);
export function WorkbookViewProvider({children,settings,onChange,onNewWindow}){
  const [temporary,setTemporary]=useState({});
  function update(sheet,key,value){
    if(onChange&&key!=='ribbon')onChange(sheet,key,value);
    else setTemporary(old=>({...old,[sheet]:{...old[sheet],[key]:value}}));
  }
  return <WorkbookViewContext.Provider value={{settings,temporary,update,onNewWindow}}>{children}</WorkbookViewContext.Provider>;
}

const identity=value=>value;
const setsToArrays=value=>value&&Object.fromEntries(Object.entries(value).filter(([,set])=>set!=null).map(([key,set])=>[key,[...set]]));
const arraysToSets=value=>value&&Object.fromEntries(Object.entries(value).filter(([,array])=>array!=null).map(([key,array])=>[key,new Set(array)]));
const encode={pageBreaks:value=>[...value],printArea:setsToArrays,hidden:setsToArrays};
const decode={pageBreaks:value=>new Set(value),printArea:arraysToSets,hidden:arraysToSets};

export function useWorksheetSetting(sheet,key,initial){
  const shared=useContext(WorkbookViewContext);
  const [fallback,setFallback]=useState(initial);
  const transient=shared?.temporary?.[sheet];
  const stored=transient&&Object.hasOwn(transient,key)?transient[key]:shared?.settings?.[sheet]?.[key];
  const value=useMemo(()=>stored===undefined?fallback:(decode[key]||identity)(stored),[stored,key,fallback]);
  function update(action){
    if(!shared){setFallback(action);return;}
    const next=typeof action==='function'?action(value):action;
    shared.update(sheet,key,(encode[key]||identity)(next));
  }
  return [value,update];
}
export const useWorkbookNewWindow=()=>useContext(WorkbookViewContext)?.onNewWindow;
export const useWorkbookRibbonTab=()=>useWorksheetSetting('workbook','ribbon','홈');
export const useWorksheetViewMode=id=>useWorksheetSetting(id,'mode','normal');
