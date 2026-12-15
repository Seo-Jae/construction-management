import { useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { restoreSheetSnapshot } from '../utils/laborSheetDocument';
import { upgradeStatementProcessRow } from '../config/laborStatementStandards';
import LaborWorkbookWorkspace from '../components/LaborWorkbookWorkspace';
import sheetCss from '../components/laborSheetEditor.css?inline';
import workbookCss from '../components/laborWorkbook.css?inline';
import { UI_FONT_FAMILY } from '../theme';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import { supabase } from '../supabaseClient';

const sheetWindowOwners = new WeakMap();

const errorText = error => {
  if (['42P01', 'PGRST205', 'PGRST202'].includes(error?.code)) return '내역서 저장 기능의 DB 설정이 아직 적용되지 않았습니다. 관리자에게 설정 적용을 요청해 주세요.';
  return error?.message || '처리 중 오류가 발생했습니다.';
};

export default function LaborStatementSettings({ projectName, canManage, launchRequest, buildingConfigs, currentUserId, currentUserName, canCreateBuildingSetup, onBuildingSetupSaved }) {
  const [versions, setVersions] = useState([]);
  const [selected, setSelected] = useState('');
  const [savedRows, setSavedRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [popup, setPopup] = useState(null);
  const [loadingRows, setLoadingRows] = useState(false);
  const popupWindow = useRef(null);
  const draftRevision = useRef(0);
  const mounted = useRef(true);
  const loadingVersion = useRef(0);
  const opening=useRef(false);
  const launched=useRef(null);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    const reserved=launchRequest?.window;
    if(reserved&&!reserved.closed) {
      popupWindow.current=reserved;
      sheetWindowOwners.set(reserved,mounted);
      if(!reserved.document.getElementById('sheet-root'))reserved.document.body.textContent='Loading...';
    }
    async function load() {
      const { data, error: loadError } = await supabase.from('labor_statement_versions')
        .select('id,revision,source_file,created_at,item_count,contract_total,execution_total')
        .eq('project_name', projectName).order('revision', { ascending: false });
      if (cancelled) return;
      if (loadError) { setError(errorText(loadError));if(reserved&&!reserved.closed)reserved.close();return; }
      setVersions(data || []); setLoadingRows(Boolean(data?.length)); setSelected(data?.[0]?.id || ''); setReady(true);
    }
    load();
    return () => {
      cancelled = true;
      mounted.current = false;
      const win = popupWindow.current;
      setTimeout(() => {
        if (!mounted.current && win && !win.closed && sheetWindowOwners.get(win) === mounted) win.close();
      }, 0);
    };
  }, [projectName]);

  useEffect(() => {
    const request = ++loadingVersion.current;
    if (!selected) return;
    supabase.from('labor_statement_versions').select('items').eq('project_name', projectName).eq('id', selected).single()
      .then(({ data, error: loadError }) => {
        if (!mounted.current || request !== loadingVersion.current) return;
        if (loadError) {setError(errorText(loadError));setReady(false);const win=popupWindow.current;if(win&&!win.closed)win.close();}
        else setSavedRows(data.items.map(upgradeStatementProcessRow));
        setLoadingRows(false);
      });
  }, [selected, projectName]);


  function detachSheet(win) {
    if (popupWindow.current === win) popupWindow.current = null;
    flushSync(() => setPopup(current => current?.window === win ? null : current));
  }
  const sheetWindow = popup?.window;
  useEffect(() => {
    if (!sheetWindow) return;
    const detach = () => detachSheet(sheetWindow);
    sheetWindow.addEventListener('pagehide', detach);
    const timer = setInterval(() => { if (sheetWindow.closed) detach(); }, 500);
    return () => {
      clearInterval(timer);
      if (!sheetWindow.closed) sheetWindow.removeEventListener('pagehide', detach);
    };
  }, [sheetWindow]);

  async function apply(result) {
    if (!canManage || !ready || result.errors.length || busy) throw Error('현재 내역을 적용할 수 없습니다.');
    setBusy(true);setError('');
    try {
      const {data,error:saveError}=await supabase.rpc('apply_labor_statement_v2',{
        p_project:projectName,p_source_file:'내역서_팝업편집.xlsx',p_items:result.rows,
        p_expected_id:versions[0]?.id||null,p_editor:result.editor,
      });
      if(saveError)throw saveError;
      if(!mounted.current)return data;
      draftRevision.current=1;
      setVersions(previous=>[data,...previous]);setSavedRows(result.rows);setSelected(data.id);
      setPopup(previous=>previous?{...previous,context:data.id}:previous);
      return data;
    } finally {if(mounted.current)setBusy(false);}
  }
  async function readVersion(id) {
    const {data,error:loadError}=await supabase.from('labor_statement_versions').select('items').eq('project_name',projectName).eq('id',id).single();
    if(loadError)throw loadError;
    return data.items.map(upgradeStatementProcessRow);
  }
  const openSheet = async (requestedWindow) => {
    if (popup && !popup.window.closed) { popup.window.focus(); return; }
    if(opening.current)return;
    const win = requestedWindow&&!requestedWindow.closed?requestedWindow:window.open('', 'laborStatementSheet', 'popup=yes,width=1480,height=860,resizable=yes,scrollbars=yes');
    if (!win) { setError('팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.'); return; }
    opening.current=true;
    popupWindow.current = win;
    sheetWindowOwners.set(win,mounted);
    win.document.title = projectName + ' · 계약·실행내역';
    win.document.body.replaceChildren();
    win.document.head.querySelector('[data-labor-sheet-style]')?.remove();
    const style = win.document.createElement('style');
    style.dataset.laborSheetStyle='true';
    style.textContent = sheetCss + workbookCss + '\nbody{font-family:' + UI_FONT_FAMILY + ';}';
    win.document.head.appendChild(style);
    const container = win.document.createElement('div'); container.id = 'sheet-root';
    win.document.body.appendChild(container);
    setBusy(true);setError('');
    try {
      const context=selected||'initial';
      const {data,error:loadError}=await supabase.from('labor_sheet_drafts').select('snapshot,revision').eq('project_name',projectName).eq('context_key',context).maybeSingle();
      if(loadError)throw loadError;
      if(!mounted.current||win.closed||sheetWindowOwners.get(win)!==mounted)return;
      draftRevision.current=data?.revision||0;
      const snapshot=data?.snapshot||null;
      setPopup({window:win,container,context,snapshot:snapshot?restoreSheetSnapshot(snapshot):null,rows:savedRows.map(row=>({...row}))});
    } catch(loadError){if(mounted.current&&sheetWindowOwners.get(win)===mounted){setError(errorText(loadError));win.close();}}
    finally{opening.current=false;if(mounted.current)setBusy(false);}

  };
  const saveSheet = async snapshot => {
    const {data,error:saveError}=await supabase.rpc('save_labor_sheet_draft_v1',{
      p_project:projectName,p_context:popup.context,p_snapshot:snapshot,p_expected_revision:draftRevision.current,
    });
    if(saveError)throw saveError;
    draftRevision.current=data.revision;

  };
  const closeSheet = () => {
    if (!sheetWindow) return;
    const desktopClose = sheetWindow.closed ? null : sheetWindow.desktopWorkbookClose;
    detachSheet(sheetWindow);
    if (sheetWindow.closed) return;
    if (desktopClose) desktopClose.finish();
    else sheetWindow.close();
  };
  useEffect(()=>{
    if(!ready||loadingRows)return;
    const token=launchRequest||'initial';
    if(launched.current===token)return;
    launched.current=token;
    if(launchRequest?.window?.closed)return;
    openSheet(launchRequest?.window);
  },[ready,loadingRows,launchRequest]);
  return <Box sx={{p:2,fontSize:'12px'}}>
    {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}
    <Box sx={{display:'flex',alignItems:'center',gap:2}}>
      {busy&&<CircularProgress size={20}/>}
      <Typography sx={{fontSize:12,color:'#64748b'}}>{busy?'내역서를 불러오는 중입니다.':popup?'계약·실행내역 작성 창이 열려 있습니다.':'계약·실행내역 작성 창을 열어 작업하세요.'}</Typography>
      <Button variant="contained" disabled={!ready||loadingRows||busy} onClick={()=>openSheet() }>{popup?'작성 창으로 이동':'내역서작성 ↗'}</Button>
    </Box>
    {popup&&createPortal(<LaborWorkbookWorkspace currentUserId={currentUserId} currentUserName={currentUserName} buildingConfigs={buildingConfigs} popup={popup.window} projectName={projectName} initialRows={popup.rows} initialSnapshot={popup.snapshot} onSave={saveSheet} canManage={canManage}
      versions={versions} onReadVersion={readVersion} onAccept={apply} onClose={closeSheet}
      canCreateBuildingSetup={canCreateBuildingSetup} onBuildingSetupSaved={onBuildingSetupSaved}/>,popup.container)}
  </Box>;
}
