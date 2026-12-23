import { useEffect, useState } from 'react';
import { Refresh, Tune, Checklist } from '@mui/icons-material';
import { supabase } from '../supabaseClient';
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, List, ListItemButton, ListItemText, TextField, Tooltip, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

export default function ProcessSettingsPanel({ catalog, selectedProcess, onSelect, onUpdate, ready, error, onRefresh, userId,
  projectName, completedUnits, totalUnits, currentReady, progressRevision }) {
  const storageKey = `progress-settings-panel:${userId || 'user'}`;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(storageKey) !== 'closed'; } catch { return true; } });
  const [manage, setManage] = useState(false);
  const [counts, setCounts] = useState({});
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!projectName || !open) return;
    const controller = new AbortController();
    supabase.rpc('main_get_progress_summary', { p_project_name: projectName })
      .abortSignal(controller.signal).then(({ data, error: failure }) => {
        if (controller.signal.aborted) return;
        setCounts(failure || !Array.isArray(data) ? {} :
          Object.fromEntries(data.map(row => [row.process_type, Number(row.completed_count)])));
      });
    return () => controller.abort();
  }, [projectName, revision, open, totalUnits, progressRevision]);
  function percentage(process) {
    const n = currentReady && process === selectedProcess ? completedUnits : counts[process];
    if (!totalUnits || n == null || n > totalUnits) return '–';
    return (n / totalUnits * 100).toFixed(1) + '%';
  }
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState('');
  const selectedIndex = catalog.findIndex(row => row.process_type === selectedProcess);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const toggle = () => {
    setOpen(!open);
    try { localStorage.setItem(storageKey, open ? 'closed' : 'open'); } catch { /* Browser storage is optional. */ }
  };
  const apply = async (action) => {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await onUpdate(action); if (action.type === 'add' || action.type === 'rename') { setName(''); setAdding(false); setEditing(''); } }
    catch (failure) { setMessage(failure.message); }
    finally { setBusy(false); }
  };
  return <Box component="aside" className="pc-card pc-settings" sx={{ width: open ? manage ? 228 : 'clamp(184px, 15vw, 242px)' : 40, flexShrink: 0 }}>
    <div className="pc-head">
      {open && <><Checklist />공종 설정<small className="pc-push">{catalog.length}개</small></>}
      <button className="pc-btn" onClick={toggle} aria-label={open ? '공종 설정 접기' : '공종 설정 펼치기'} aria-expanded={open}>
        {open ? <ChevronRightIcon /> : <ChevronLeftIcon />}
      </button>
    </div>
    {open ? <>
      {(manage || !catalog.length) && <Box sx={{ p: 1, display: 'flex', gap: 0.5 }}>
        {[
          { label: '공종 추가', icon: <AddIcon />, disabled: false, action: () => { setMessage(''); setName(''); setEditing(''); setAdding(true); } },
          { label: '선택 공종 목록에서 제외 (실적 보존)', icon: <RemoveIcon />, disabled: selectedIndex < 0, action: () => apply({ type: 'archive', name: selectedProcess }) },
          { label: '위로 이동', icon: <ArrowUpwardIcon />, disabled: selectedIndex <= 0, action: () => apply({ type: 'move', name: selectedProcess, direction: -1 }) },
          { label: '아래로 이동', icon: <ArrowDownwardIcon />, disabled: selectedIndex < 0 || selectedIndex >= catalog.length - 1, action: () => apply({ type: 'move', name: selectedProcess, direction: 1 }) },
          { label: '공종명 수정', icon: <EditOutlinedIcon />, disabled: selectedIndex < 0, action: () => { setMessage(''); setName(catalog[selectedIndex].display_name || selectedProcess); setEditing(selectedProcess); } },
        ].map(button => <Tooltip key={button.label} title={button.label}><span><IconButton size="small" aria-label={button.label} disabled={busy || !ready || button.disabled} onClick={button.action}
          sx={{ color: 'var(--erp-blue)', border: '1px solid var(--erp-line)', '&.Mui-disabled': { color: '#8493a0' } }}>{button.icon}</IconButton></span></Tooltip>)}
      </Box>}
      {(message || error) && <Alert severity="warning" sx={{ mx: 1 }}>{message || error}</Alert>}
      <List dense disablePadding sx={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
        {catalog.map(({ process_type: process, display_name, is_enabled }) => <ListItemButton key={process} selected={selectedProcess === process} onClick={() => onSelect(process)}
          sx={{ py: 0.5, px: 1.25, minHeight: 37, borderBottom: '1px solid var(--erp-rule)',
            '&.Mui-selected, &.Mui-selected:hover': { bgcolor: 'var(--erp-selected)', color: 'var(--erp-navy)', boxShadow: 'inset 3px 0 var(--erp-blue)' } }}>
          {manage && <Checkbox size="small" checked={is_enabled} disabled={busy || !ready} onClick={event => event.stopPropagation()}
            onChange={event => apply({ type: 'toggle', name: process, enabled: event.target.checked })}
            slotProps={{ input: { 'aria-label': `${display_name || process} 연계 포함` } }} sx={{ p: 0.5, mr: 0.5, color: 'inherit', '&.Mui-checked': { color: 'var(--erp-blue)' } }} />}
          <ListItemText primary={display_name || process} slotProps={{ primary: { sx: { fontSize: '0.8rem', overflowWrap: 'anywhere' } } }} />
          <span className="pc-setting-count">{percentage(process)}</span>
        </ListItemButton>)}
      </List>
      <div className="pc-foot">
        <button className="pc-btn" aria-pressed={manage} onClick={() => setManage(!manage)}><Tune />공종 관리</button>
        <button className="pc-btn" aria-label="새로고침" title="새로고침" disabled={busy}
          onClick={() => { setRevision(v => v+1); onRefresh(); }}><Refresh /></button>
      </div>
    </> : <Typography sx={{ writingMode: 'vertical-rl', alignSelf: 'center', mt: 1, fontSize: '0.8rem' }}>공종 설정</Typography>}
    <Dialog open={adding || Boolean(editing)} onClose={() => { if (!busy) { setAdding(false); setEditing(''); } }} fullWidth maxWidth="xs">
      <DialogTitle>{editing ? '공종명 수정' : '공종 추가'}</DialogTitle>
      <DialogContent><TextField autoFocus fullWidth size="small" label="공종명" value={name} onChange={event => setName(event.target.value)} sx={{ mt: 1 }} slotProps={{ htmlInput: { maxLength: 60 } }}
        helperText={editing ? '기존 작업 실적과 설정은 유지됩니다.' : '목록에서 제외한 공종은 같은 이름으로 복원할 수 있습니다.'} />
        {message && <Alert severity="error">{message}</Alert>}
      </DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => { setAdding(false); setEditing(''); }}>취소</Button><Button disabled={busy || !name.trim()} onClick={() => apply(editing ? { type: 'rename', name: editing, displayName: name } : { type: 'add', name })}>{editing ? '저장' : '추가'}</Button></DialogActions>
    </Dialog>
  </Box>;
}
