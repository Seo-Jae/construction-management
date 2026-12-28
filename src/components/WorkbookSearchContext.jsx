import {createContext,useCallback,useContext,useEffect,useEffectEvent,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {compareWorksheetSearchCells} from '../utils/workbookSearch';
import {WorkbookFindDialog} from './WorkbookFindDialog';

const WorkbookSearchContext=createContext(null);
export const useWorkbookSearch=()=>useContext(WorkbookSearchContext);

export function WorkbookSearchProvider({popup,activeSheet,tabs,findInSheet,activateSheet,focusSheet,children}){
  const controllers=useRef(new Map()),activeRef=useRef(activeSheet),pending=useRef(null);
  const [request,setRequest]=useState(null);
  activeRef.current=activeSheet;
  const register=useCallback((sheet,controller)=>{
    controllers.current.set(sheet,controller);
    return ()=>{if(controllers.current.get(sheet)===controller)controllers.current.delete(sheet);};
  },[]);
  const open=useCallback((mode,fromDialog=false)=>{
    const sheet=activeRef.current;
    const controller=controllers.current.get(sheet)?.current;
    setRequest({
      mode:mode==='replace'&&controller?.replace?'replace':'find',
      scope:!controller?'workbook':undefined,
      selection:controller&&!fromDialog?{sheet,...controller.selection()}:undefined,
    });
  },[]);
  const context=useMemo(()=>({register,open}),[register,open]);
  const shortcut=useEffectEvent(event=>{
    if((!event.ctrlKey&&!event.metaKey)||event.shiftKey||event.altKey||event.isComposing||event.keyCode===229)return;
    const key=event.code==='KeyF'?'f':event.code==='KeyH'?'h':event.key.toLowerCase();
    if(key!=='f'&&key!=='h')return;
    if(event.target.closest?.('.lw-expanded-cell-input,[aria-modal="true"]')||
      [...popup.document.querySelectorAll('.sheet-dialog-backdrop,[aria-modal="true"]')].some(dialog=>dialog.getClientRects().length))return;
    event.preventDefault();
    event.stopPropagation();
    if(!event.repeat)open(key==='h'?'replace':'find',Boolean(event.target.closest?.('.lw-find-dialog')));
  });
  useEffect(()=>{
    const handle=event=>shortcut(event);
    popup.addEventListener('keydown',handle,true);
    return ()=>popup.removeEventListener('keydown',handle,true);
  },[popup]);
  useLayoutEffect(()=>{
    if(pending.current?.cell.sheet!==activeSheet)return;
    const {cell,done}=pending.current;
    pending.current=null;
    controllers.current.get(activeSheet)?.current?.jump(cell);
    popup.requestAnimationFrame(done);
  },[activeSheet,popup]);

  const controller=()=>controllers.current.get(activeSheet)?.current;
  function find(options){
    const scope=options.scope==='workbook'?tabs:[{id:activeSheet,label:tabs.find(tab=>tab.id===activeSheet)?.label??activeSheet}];
    return scope.flatMap(({id,label},sheetOrder)=>{
      const local=controllers.current.get(id)?.current;
      const matches=local?local.find(options):findInSheet(id,options);
      return matches.sort((a,b)=>compareWorksheetSearchCells(a,b,options.order))
        .map(cell=>({...cell,sheet:id,sheetLabel:label,sheetOrder}));
    });
  }
  async function jump(cell,done){
    if(cell.sheet===activeSheet){
      if(controller()?.jump(cell)!==true)return false;
      popup.requestAnimationFrame(done);
      return true;
    }
    // The sheet can commit before the async confirmation returns.
    const target={cell,done};
    pending.current=target;
    if(!await activateSheet(cell.sheet)){
      if(pending.current===target)pending.current=null;
      return false;
    }
    return true;
  }
  function close(){
    pending.current=null;
    setRequest(null);
    focusSheet();
  }
  function undo(){
    const action=controller()?.undo;
    if(!action)return false;
    action();
    return true;
  }

  return <WorkbookSearchContext.Provider value={context}>
    {children}
    {request&&<WorkbookFindDialog popup={popup} request={request} find={find} jump={jump} activeSheet={activeSheet}
      activeCell={()=>({sheet:activeSheet,address:controller()?.address()??'',sheetOrder:tabs.findIndex(sheet=>sheet.id===activeSheet)})}
      selection={()=>({sheet:activeSheet,...controller()?.selection()})}
      replace={controller()?.replace?(...args)=>controller()?.replace?.(...args):undefined}
      onUndo={undo} allowWorkbook onClose={close}/>}
  </WorkbookSearchContext.Provider>;
}
