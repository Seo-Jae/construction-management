import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, Typography } from '@mui/material';
import { supabase } from '../supabaseClient';
import { COLUMNS, downloadStatement, readStatementWorkbook, totalsFor } from '../utils/laborStatementExcel';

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
  const [page, setPage] = useState(0);
  const fileInput = useRef(null);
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
      setVersions(data || []); setSelected(data?.[0]?.id || ''); setReady(true);
    }
    load();
    return () => { cancelled = true; mounted.current = false; };
  }, [projectName]);

  useEffect(() => {
    const request = ++loadingVersion.current;
    if (!selected) return;
    supabase.from('labor_statement_versions').select('items').eq('project_name', projectName).eq('id', selected).single()
      .then(({ data, error: loadError }) => {
        if (!mounted.current || request !== loadingVersion.current) return;
        if (loadError) setError(errorText(loadError));
        else setSavedRows(data.items);
      });
  }, [selected, projectName]);

  async function download(current = false) {
    setBusy(true); setError('');
    try { await downloadStatement(projectName, current ? savedRows : []); }
    catch (downloadError) { if (mounted.current) setError(errorText(downloadError)); }
    finally { if (mounted.current) setBusy(false); }
  }
  async function upload(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    setPreview(null); setNotice(''); setError(''); setPage(0); setBusy(true);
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
      const { data, error: saveError } = await supabase.rpc('apply_labor_statement_v1', {
        p_project: projectName, p_source_file: fileName, p_items: preview.rows,
        p_expected_id: versions[0]?.id || null,
      });
      if (saveError) throw saveError;
      if (!mounted.current) return;
      setVersions(previous => [data, ...previous]);
      setSavedRows(preview.rows); setSelected(data.id); setPreview(null); setPage(0);
      setNotice('계약·실행내역 ' + data.revision + '차 버전을 적용했습니다.');
    } catch (saveError) { if (mounted.current) setError(errorText(saveError)); }
    finally { if (mounted.current) setBusy(false); }
  }
  return <Stack spacing={2} sx={{ p: { xs: 1, md: 2 }, minWidth: 0 }}>
    <Typography variant="h5" fontWeight={700}>내역서 연동 및 설정</Typography>
    <Typography color="text.secondary">{projectName} · 계약과 실행의 수량·재료비·노무비·경비를 관리합니다.</Typography>
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={2}>
        <Typography fontWeight={700}>1. 양식 다운로드 → 2. 작성 파일 업로드 → 3. 검토 후 시스템 적용</Typography>
        <Typography variant="body2">엑셀의 ‘C.계약,실행,집행’ 구조를 기준으로 작성합니다. 금액은 원 단위 반올림으로 다시 계산하며, 적용할 때 전체 내역을 새 버전으로 보존합니다.</Typography>
        <Stack direction="row" gap={1} flexWrap="wrap">
          <Button variant="outlined" disabled={busy} onClick={() => download()}>1. 작성 양식 다운로드</Button>
          <Button variant="outlined" disabled={busy || !canManage} onClick={() => fileInput.current?.click()}>2. 작성 파일 업로드</Button>
          <Button variant="contained" disabled={busy || !ready || !canManage || !preview || Boolean(preview.errors.length)} onClick={apply}>3. 시스템 적용</Button>
          {busy && <CircularProgress size={24} />}
        </Stack>
        <input ref={fileInput} type="file" accept=".xlsx" hidden onChange={upload} />
        {!canManage && <Alert severity="info">이 현장 내역은 조회만 가능합니다.</Alert>}
      </Stack>
    </Paper>
    {error && <Alert severity="error">{error}</Alert>}
    {notice && <Alert severity="success">{notice}</Alert>}
    {preview && <Alert severity={preview.errors.length ? 'error' : 'info'}>
      <Typography variant="body2">{fileName} · 정상 품목 {preview.rows.length}개 · 오류 {preview.errors.length}건</Typography>
      {preview.errors.length ? <>
        <Typography variant="body2">오류를 수정해 다시 업로드해 주세요. 오류가 있으면 전체 적용을 차단합니다.</Typography>
        <Box sx={{ maxHeight: 220, overflow: 'auto' }}>{preview.errors.map((message, i) => <Typography key={i} variant="body2">{message}</Typography>)}</Box>
      </> : <Typography variant="body2">아래 미리보기를 확인한 뒤 ‘시스템 적용’을 누르세요. 아직 저장되지 않았습니다.</Typography>}
      <Button size="small" disabled={busy} onClick={() => { setPreview(null); setPage(0); }}>업로드 취소</Button>
    </Alert>}
    <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center">
      <TextField select label="적용 이력" size="small" value={selected} disabled={busy || Boolean(preview) || !versions.length} sx={{ minWidth: 300 }} onChange={event => { setSavedRows([]); setSelected(event.target.value); setPage(0); }}>
        {!versions.length && <MenuItem value="">저장된 내역 없음</MenuItem>}
        {versions.map((version, i) => <MenuItem key={version.id} value={version.id}>{version.revision}차 {i === 0 ? '(현재 적용)' : '(이전 내역)'} · {new Date(version.created_at).toLocaleString('ko-KR')}</MenuItem>)}
      </TextField>
      <Button disabled={busy || Boolean(preview) || !savedRows.length} onClick={() => download(true)}>선택 내역 다운로드</Button>
    </Stack>
    <Stack direction="row" gap={3} flexWrap="wrap">
      <Typography>품목 <b>{rows.length}개</b></Typography>
      <Typography>계약 <b>{money(totals.contract)}원</b></Typography>
      <Typography>실행 <b>{money(totals.execution)}원</b></Typography>
      <Typography>계약·실행 차액 <b>{money(totals.contract - totals.execution)}원</b></Typography>
    </Stack>
    <Paper variant="outlined">
      <TableContainer sx={{ maxHeight: 560 }}>
        <Table stickyHeader size="small" sx={{ minWidth: 2500 }}>
          <TableHead><TableRow><TableCell>번호</TableCell>{COLUMNS.map(([key, label]) => <TableCell key={key} sx={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{label}</TableCell>)}</TableRow></TableHead>
          <TableBody>
            {rows.slice(page * 50, (page + 1) * 50).map((row, index) => <TableRow key={page * 50 + index}>
              <TableCell>{page * 50 + index + 1}</TableCell>
              {COLUMNS.map(([key]) => <TableCell key={key} align={typeof row[key] === 'number' ? 'right' : 'left'} sx={{ minWidth: key === 'specification' ? 200 : 80 }}>{typeof row[key] === 'number' ? money(row[key]) : row[key]}</TableCell>)}
            </TableRow>)}
            {!rows.length && <TableRow><TableCell colSpan={21}>양식을 다운로드해 작성한 뒤 업로드해 주세요.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination component="div" count={rows.length} page={page} rowsPerPage={50} rowsPerPageOptions={[50]} onPageChange={(_event, next) => setPage(next)} labelDisplayedRows={({from, to, count}) => from + '–' + to + ' / ' + count} />
    </Paper>
  </Stack>;
}
