import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { restoreSheetSnapshot } from '../utils/laborSheetDocument';
import LaborSheetEditor from '../components/LaborSheetEditor';
import sheetCss from '../components/laborSheetEditor.css?inline';
import { UI_FONT_FAMILY } from '../theme';
import { Alert, Box, Button, CircularProgress, MenuItem, Paper, TextField, Typography } from '@mui/material';
import { supabase } from '../supabaseClient';
import { downloadStatement, readStatementWorkbook, totalsFor } from '../utils/laborStatementExcel';

const money = value => Number(value || 0).toLocaleString('ko-KR');
const errorText = error => {
  if (['42P01', 'PGRST205', 'PGRST202'].includes(error?.code)) return '내역서 저장 기능의 DB 설정이 아직 적용되지 않았습니다. 관리자에게 설정 적용을 요청해 주세요.';
  return error?.message || '처리 중 오류가 발생했습니다.';
};

export default function LaborStatementSettings({ projectName, canManage }) {
  const [versions, setVersions] = useState([]);
  const [selected, setSelected] = useState('');
  const [savedRows, setSavedRows] = useState([]);
  const [preview, setPreview] = useState(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [popup, setPopup] = useState(null);
  const [loadingRows, setLoadingRows] = useState(false);
  const fileInput = useRef(null);
  const popupWindow = useRef(null);
  const draftRevision = useRef(0);
  const mounted = useRef(true);
  const loadingVersion = useRef(0);
  const rows = preview ? preview.rows : savedRows;
  const totals = totalsFor(rows);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    async function load() {
      const { data, error: loadError } = await supabase.from('labor_statement_versions')
        .select('id,revision,source_file,created_at,item_count,contract_total,execution_total')
        .eq('project_name', projectName).order('revision', { ascending: false });
      if (cancelled) return;
      if (loadError) { setError(errorText(loadError)); return; }
      setVersions(data || []); setLoadingRows(Boolean(data?.length)); setSelected(data?.[0]?.id || ''); setReady(true);
    }
    load();
    return () => { cancelled = true; mounted.current = false; const win = popupWindow.current; setTimeout(() => { if (win && !win.closed) win.close(); }, 0); };
  }, [projectName]);

  useEffect(() => {
    const request = ++loadingVersion.current;
    if (!selected) return;
    supabase.from('labor_statement_versions').select('items').eq('project_name', projectName).eq('id', selected).single()
      .then(({ data, error: loadError }) => {
        if (!mounted.current || request !== loadingVersion.current) return;
        if (loadError) setError(errorText(loadError));
        else setSavedRows(data.items);
        setLoadingRows(false);
      });
  }, [selected, projectName]);


  useEffect(() => {
    if (!popup) return;
    const timer = setInterval(() => { if (popup.window.closed) setPopup(null); }, 500);
    return () => clearInterval(timer);
  }, [popup]);

  async function download(current = false) {
    setBusy(true); setError('');
    try { await downloadStatement(projectName, current ? savedRows : []); }
    catch (downloadError) { if (mounted.current) setError(errorText(downloadError)); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function upload(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    setPreview(null); setNotice(''); setError(''); setBusy(true);
    try {
      if (!/\.xlsx$/i.test(file.name)) throw new Error('배포 양식으로 작성한 .xlsx 파일을 선택해 주세요.');
      if (file.size > 10 * 1024 * 1024) throw new Error('10MB 이하 파일을 업로드해 주세요.');
      const parsed = await readStatementWorkbook(await file.arrayBuffer(), projectName);
      if (mounted.current) { setPreview(parsed); setFileName(file.name); }
    } catch (uploadError) { if (mounted.current) setError(errorText(uploadError)); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function apply() {
    if (!canManage || !ready || !preview || preview.errors.length || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error: saveError } = await supabase.rpc('apply_labor_statement_v2', {
        p_project: projectName, p_source_file: fileName, p_items: preview.rows,
        p_expected_id: versions[0]?.id || null, p_editor: preview.editor || null,
      });
      if (saveError) throw saveError;
      if (!mounted.current) return;
      setVersions(previous => [data, ...previous]);
      setSavedRows(preview.rows); setSelected(data.id); setPreview(null);
      setNotice('계약·실행내역 ' + data.revision + '차 버전을 적용했습니다.');
    } catch (saveError) { if (mounted.current) setError(errorText(saveError)); }
    finally { if (mounted.current) setBusy(false); }
  }
  const openSheet = async () => {
    if (popup && !popup.window.closed) { popup.window.focus(); return; }
    const win = window.open('', 'laborStatementSheet', 'popup=yes,width=1480,height=860,resizable=yes,scrollbars=yes');
    if (!win) { setError('팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.'); return; }
    popupWindow.current = win;
    win.document.title = projectName + ' · 계약·실행내역';
    win.document.body.replaceChildren();
    const style = win.document.createElement('style');
    style.textContent = sheetCss + '\nbody{font-family:' + UI_FONT_FAMILY + ';}';
    win.document.head.appendChild(style);
    const container = win.document.createElement('div'); container.id = 'sheet-root';
    win.document.body.appendChild(container);
    setBusy(true);setError('');
    try {
      const context=selected||'initial';
      const {data,error:loadError}=await supabase.from('labor_sheet_drafts').select('snapshot,revision').eq('project_name',projectName).eq('context_key',context).maybeSingle();
      if(loadError)throw loadError;
      if(!mounted.current||win.closed)return;
      draftRevision.current=data?.revision||0;
      const snapshot=preview?(preview.editor||null):(data?.snapshot||null);
      setPopup({window:win,container,context,snapshot:snapshot?restoreSheetSnapshot(snapshot):null,rows:rows.map(row=>({...row}))});
    } catch(loadError){setError(errorText(loadError));win.close();}
    finally{if(mounted.current)setBusy(false);}

  };
  const saveSheet = async snapshot => {
    const {data,error:saveError}=await supabase.rpc('save_labor_sheet_draft_v1',{
      p_project:projectName,p_context:popup.context,p_snapshot:snapshot,p_expected_revision:draftRevision.current,
    });
    if(saveError)throw saveError;
    draftRevision.current=data.revision;
  };
  const closeSheet = () => {
    const win = popup?.window;
    setPopup(null);
    setTimeout(() => { if (win && !win.closed) win.close(); }, 0);
  };
  const locked = busy || Boolean(popup);
  const selectedVersion = versions.find(version => version.id === selected);
  return <Box sx={{ p: 2, fontSize: '12px' }}>
    <Paper variant="outlined" sx={{ p: 1.5, mb: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Button variant="outlined" disabled={locked} onClick={() => download()}>양식 다운로드</Button>
          <Button variant="outlined" disabled={locked || !canManage} onClick={() => fileInput.current?.click()}>엑셀 업로드</Button>
          <Button variant="contained" disabled={busy || loadingRows || Boolean(preview?.errors.length)} onClick={openSheet}>내역서 열기 ↗</Button>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {busy && <CircularProgress size={20} />}
          <Typography sx={{ fontSize: '12px', color: preview ? '#b45309' : '#64748b' }}>{preview ? '적용 대기' : selectedVersion ? selectedVersion.revision + '차 내역' : '등록 전'}</Typography>
          <Button variant="contained" color="success" disabled={locked || !ready || !canManage || !preview || Boolean(preview.errors.length)} onClick={apply}>시스템 적용</Button>
        </Box>
      </Box>
      <input ref={fileInput} type="file" accept=".xlsx" hidden onChange={upload} />
    </Paper>
    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
    {notice && <Alert severity="success" sx={{ mb: 2 }}>{notice}</Alert>}
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, gap: 1.5, mb: 2 }}>
      {[['품목', rows.length.toLocaleString('ko-KR'), '개'], ['계약금액', money(totals.contract), '원'], ['실행금액', money(totals.execution), '원'], ['계약·실행 차액', money(totals.contract - totals.execution), '원']].map(([label, value, unit]) =>
        <Paper key={label} variant="outlined" sx={{ px: 2, py: 1.5 }}>
          <Typography sx={{ color: '#64748b', fontSize: '12px', mb: 0.75 }}>{label}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.5 }}><Typography sx={{ fontSize: '18px', fontWeight: 700 }}>{value}</Typography><Typography sx={{ fontSize: '12px', color: '#64748b' }}>{unit}</Typography></Box>
        </Paper>)}
    </Box>
    <Paper variant="outlined" sx={{ p: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
        <TextField select label="적용 이력" size="small" value={selected} disabled={locked || Boolean(preview) || !versions.length} sx={{ minWidth: 300 }}
          onChange={event => { setSavedRows([]); setLoadingRows(true); setSelected(event.target.value); }}>
          {!versions.length && <MenuItem value="">저장된 내역 없음</MenuItem>}
          {versions.map((version, i) => <MenuItem key={version.id} value={version.id}>{version.revision}차 {i === 0 ? '(현재 적용)' : ''} · {new Date(version.created_at).toLocaleString('ko-KR')}</MenuItem>)}
        </TextField>
        <Button disabled={locked || loadingRows || Boolean(preview) || !savedRows.length} onClick={() => download(true)}>내역 다운로드</Button>
      </Box>
      {preview && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5 }}>
        <Typography sx={{ fontSize: '12px', flex: 1 }}>{fileName} · {preview.rows.length}개 품목{preview.errors.length ? ' · 오류 ' + preview.errors.length + '건' : ''}</Typography>
        <Button size="small" disabled={locked} onClick={() => setPreview(null)}>취소</Button>
      </Box>}
      {!!preview?.errors.length && <Alert severity="error" sx={{ mt: 1, maxHeight: 180, overflow: 'auto' }}>{preview.errors.map((message, i) => <div key={i}>{message}</div>)}</Alert>}
    </Paper>
    {popup && createPortal(<LaborSheetEditor popup={popup.window} projectName={projectName} initialRows={popup.rows} initialSnapshot={popup.snapshot} onSave={saveSheet} canManage={canManage}
      onAccept={result => { setPreview(result); setFileName('내역서_팝업편집.xlsx'); setNotice(''); setError(''); }} onClose={closeSheet} />, popup.container)}
  </Box>;
}
