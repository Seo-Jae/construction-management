import { useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, TextField, Typography } from '@mui/material';
import FieldPanel from './FieldPanel.jsx';

export default function MainProcessSettingsDialog({ open, names, selected, onSave, panel, axisStep }) {
  // Switching panels hides these edits. Only Apply or an explicit close ends the draft.
  const [selection, setDraft] = useState(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [stepInput, setStepDraft] = useState(null);
  if (!open) return null;
  const draft = selection ?? selected ?? names;
  const stepDraft = stepInput ?? String(axisStep ?? 10);
  const close = () => {
    setDraft(null);
    setStepDraft(null);
    setSearch('');
    setError('');
    panel.close();
  };
  const apply = () => {
    const step = Number(stepDraft);
    if (axisStep !== undefined && (!Number.isSafeInteger(step) || step < 1 || !Number.isSafeInteger(step * 5))) {
      setError('눈금 단위는 1 이상의 정수로 입력해주세요.'); return;
    }
    try { onSave(draft, step); close(); } catch { setError('설정을 저장하지 못했습니다. 브라우저 저장소 설정을 확인해주세요.'); }
  };
  return <FieldPanel panel={{ ...panel, close }} title={axisStep === undefined ? '공정별 진행률 표시 설정' : '주요공정 표시 설정'}
    actions={<><Button variant="outlined" onClick={close}>취소</Button>
      <Button variant="contained" onClick={apply}>적용</Button></>}>
    {error && <Alert severity="error">{error}</Alert>}
      <Box sx={{ p: 2, bgcolor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
        {axisStep !== undefined && <TextField
          fullWidth size="small" label="세로축 눈금 단위 (세대)" type="number" value={stepDraft}
          onChange={(event) => setStepDraft(event.target.value)}
          slotProps={{ htmlInput: { min: 1, step: 1 } }}
          helperText="눈금이 20세대면 최대 100세대까지 표시합니다."
          sx={{ mb: 2, bgcolor: '#fff' }} />}
        <Typography sx={{ fontSize: '0.88rem', fontWeight: 500, lineHeight: 1.85, color: '#334155', mb: 1.5 }}>화면에 표시할 공정을 선택하세요. 설정은 계정과 현장별로 저장됩니다.</Typography>
        <TextField fullWidth size="small" label="공정 검색" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ bgcolor: '#fff' }} />
        <Box sx={{ mt: 1, display: 'flex', gap: 1 }}>
          <Button onClick={() => setDraft(names)}>전체 선택</Button><Button onClick={() => setDraft([])}>전체 해제</Button>
        </Box>
      </Box>
      <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        {names.filter((name) => name.toLowerCase().includes(search.trim().toLowerCase())).map((name) => <FormControlLabel key={name}
          sx={{ m: 0, py: 0, '& .MuiFormControlLabel-label': { fontSize: 14, fontWeight: 500, lineHeight: 1.6, color: '#334155', overflowWrap: 'anywhere' } }} label={name}
          control={<Checkbox checked={draft.includes(name)} onChange={(e) => setDraft(e.target.checked ? [...draft, name] : draft.filter((value) => value !== name))} />} />)}
        {names.length === 0 && <Typography sx={{ fontSize: '0.88rem', color: '#64748b' }}>등록된 공정이 없습니다.</Typography>}
      </Box>
  </FieldPanel>;
}
