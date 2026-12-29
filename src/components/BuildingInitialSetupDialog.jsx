import DashboardToast from '../components/DashboardToast.jsx';
import { confirmAction } from '../utils/erpFeedback.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Button, ButtonBase, Dialog, DialogContent, DialogTitle, IconButton,
  Checkbox, FormControlLabel, Table, TableBody, TableCell, TableHead, TableRow, TextField,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded';
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined';
import { setupPreview } from '../utils/setupPreview.js';
import './BuildingInitialSetupDialog.css';
import FittedBuildingPreview from './FittedBuildingPreview.jsx';
import { buildSetupConfig, newBuildingSetupDraft, newSetupLine } from '../utils/buildingSetupDraft.js';
import { countUniqueUnits } from '../utils/buildingUnits.js';
import { validateInitialBuildings } from '../utils/buildingStartup.js';
import { supabase } from '../supabaseClient';
import { createSetupSaveChanges, restoreSetupBuilding, sameSetupDraft, stageSetupBuilding } from '../utils/buildingSetupPersistence.js';


export default function BuildingInitialSetupDialog({ open, onClose, projectName, onSaved, mandatory = false, onRegister }) {
  const registering = Boolean(onRegister);
  const [buildings, setBuildings] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(newBuildingSetupDraft);
  const [error, setError] = useState('');
  const [specialLine, setSpecialLine] = useState(null);
  const [selectedLine, setSelectedLine] = useState(0);
  const [showAllBuildings, setShowAllBuildings] = useState(false);
  const [saveNotice, setSaveNotice] = useState({ open: false, key: 0 });
  const [loading, setLoading] = useState(!registering);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const editor = useRef(null);
  const nameInput = useRef(null);
  useEffect(() => {
    editor.current?.scrollTo(0, 0);
  }, [selectedId]);
  useEffect(() => {
    // A new project has no persisted buildings. Do not read another site's
    // settings or reset the draft when the user goes back to edit its name.
    if (registering) return;
    let active = true;
    const load = async () => {
      try {
        const { data, error } = await supabase.from('building_settings').select('building_name,config_json').eq('project_name', projectName);
        if (error) throw error;
        if (!active) return;
        const loaded = data.map(restoreSetupBuilding).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
        setBuildings(loaded);
        setSelectedId(loaded[0]?.id || null);
        setDraft(loaded[0] ? structuredClone(loaded[0]) : newBuildingSetupDraft());
      } catch (error) {
        if (active) { setError(`골구도를 불러오지 못했습니다. ${error.message}`); setLoadFailed(true); }
      } finally { if (active) setLoading(false); }
    };
    load();
    return () => { active = false; };
  }, [projectName, registering]);
  const selectLine = (index) => {
    setSelectedLine(index);
    setSpecialLine((previous) => draft.lines[index].specialFloors.length > 0 || previous === index ? index : null);
  };
  const summaries = useMemo(() => buildings.map(b => ({ ...b, units: countUniqueUnits(b.config) })), [buildings]);
  const { current, problem } = useMemo(() => {
    try {
      const config = draft.unsupported ? draft.config : buildSetupConfig(draft);
      const name = draft.name.trim() || '동명 미입력';
      const display = setupPreview(name, config, selectedLine + 1);
      return { current: { id: selectedId ?? 'draft', name, config, display,
        units: display.counts.reduce((sum, value) => sum + value, 0) } };
    } catch (issue) {
      return { problem: issue.message };
    }
  }, [draft, selectedId, selectedLine]);
  const allBuildings = summaries.filter(b => b.id !== selectedId);
  if (current) allBuildings.splice(selectedId ? summaries.findIndex(b => b.id === selectedId) : allBuildings.length, 0, current);
  const total = allBuildings.reduce((sum, b) => sum + b.units, 0);
  const previewBuildings = showAllBuildings ? allBuildings : current ? [current] : [];
  const updateLine = (index, field, value) => {
    const nextValue = field === 'type' ? value.toUpperCase() : value;
    setDraft((previous) => ({ ...previous, lines: previous.lines.map((line, i) => i === index ? { ...line, [field]: nextValue } : line) }));
    setError('');
  };
  const updateSpecial = (index, field, value) => {
    const nextValue = field === 'type' ? value.toUpperCase() : value;
    updateLine(specialLine, 'specialFloors', draft.lines[specialLine].specialFloors.map((special, i) => i === index ? { ...special, [field]: nextValue, ...(field === 'excluded' && value ? { mergeLines: '' } : {}) } : special));
  };
  const updateDraft = (field) => (event) => {
    setDraft((previous) => ({ ...previous, [field]: event.target.value }));
    setError('');
  };
  const startNew = () => {
    try { setBuildings(stageSetupBuilding(buildings, draft, selectedId)); }
    catch (error) { setError(error.message); return; }
    setSelectedId(null);
    setSelectedLine(0);
    setSpecialLine(null);
    setDraft(newBuildingSetupDraft());
    setError('');
    requestAnimationFrame(() => {
      nameInput.current?.focus();
      editor.current?.scrollTo(0, 0);
      editor.current?.closest('.gs-layout')?.querySelector('.gs-building[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  };
  const selectBuilding = building => {
    if (building.id === selectedId) return;
    try { setBuildings(stageSetupBuilding(buildings, draft, selectedId)); }
    catch (error) { setError(error.message); return; }
    setSelectedId(building.id);
    setDraft(structuredClone(building));
    setSelectedLine(0);
    setSpecialLine(null);
    setError('');
  };
  const saveBuildings = async (closeAfterSave = false) => {
    if (savingRef.current || loading || loadFailed) return;
    setSaveNotice((previous) => ({ ...previous, open: false }));
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const staged = stageSetupBuilding(buildings, draft, selectedId);
      if (registering) {
        await onRegister(staged);
        return;
      }
      if (mandatory) validateInitialBuildings(staged);
      if (!closeAfterSave && !staged.length) throw new Error('동명과 라인 정보를 입력해주세요.');
      const changes = createSetupSaveChanges(staged);
      let saved = staged;
      if (changes.length) {
        const { data, error } = await supabase.rpc('save_building_setup_v199', { p_project: projectName, p_changes: changes });
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('저장 결과를 확인하지 못했습니다. 다시 열어 확인해주세요.');
        saved = data.map(restoreSetupBuilding).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
      }
      if (mandatory) validateInitialBuildings(saved);
      if (changes.length || mandatory) {
        onSaved?.(projectName, Object.fromEntries(saved.map(building => [building.name, building.config])));
      }
      if (mandatory) return;
      setBuildings(saved);
      const current = saved.find(building => building.name === draft.name.trim());
      if (current) { setSelectedId(current.id); setDraft(structuredClone(current)); }
      if (closeAfterSave) onClose();
      else setSaveNotice(previous => ({ open: true, key: previous.key + 1 }));
    } catch (error) {
      setError(error.code === 'PGRST202' ? '골구도 저장 기능의 DB 설정이 필요합니다. 입력 내용은 유지됩니다.' : `저장하지 못했습니다. ${error.message}`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const handleClose = () => {
    if (savingRef.current) return;
    if (registering) {
      setError('');
      onClose(buildings.length > 0 || !sameSetupDraft(draft, newBuildingSetupDraft()));
      return;
    }
    if (loading || loadFailed) onClose();
    else saveBuildings(true);
  };

  const removeDraftBuilding = async () => {
    if (!registering || savingRef.current || !(await confirmAction('선택한 동의 입력 내용을 삭제하시겠습니까?'))) return;
    const remaining = buildings.filter(building => building.id !== selectedId);
    setBuildings(remaining);
    setSelectedId(remaining[0]?.id ?? null);
    setDraft(remaining[0] ? structuredClone(remaining[0]) : newBuildingSetupDraft());
    setSelectedLine(0);
    setSpecialLine(null);
    setError('');
  };

  const changeLineCount = (delta) => {
    const lines = delta > 0 ? [...draft.lines, newSetupLine()] : draft.lines.slice(0, -1);
    setSelectedLine(lines.length - 1);
    setSpecialLine(null);
    setDraft({ ...draft, lines });
    setError('');
    if (delta > 0) requestAnimationFrame(() => {
      editor.current?.querySelector('tbody tr:last-child input')?.focus();
    });
  };
  const number = value => value == null ? '—' : value.toLocaleString('ko-KR');
  const buildingRow = building => {
    const active = building.id === selectedId;
    const shown = active ? current : building;
    return (
      <ButtonBase key={building.id ?? 'new'} aria-pressed={active} className="gs-building"
        onClick={() => selectBuilding(building)}>
        <strong>{active ? draft.name.trim() || '새 동' : building.name}</strong>
        <span>{number(shown?.units)}세대</span>
        <small>최고 {shown?.config.floors ?? '—'}층 · {active ? draft.lines.length : building.lines.length}라인</small>
      </ButtonBase>
    );
  };
  const field = (line, index, key, label, placeholder) => (
    <TextField size="small" fullWidth type={key === 'floors' ? 'number' : 'text'}
      placeholder={placeholder} value={line[key]} onChange={event => updateLine(index, key, event.target.value)}
      slotProps={{ htmlInput: { 'aria-label': (index + 1) + '라인 ' + label,
        ...(key === 'floors' ? { min: 1, max: 100 } : {}) } }} />
  );
  const locked = loading || saving || loadFailed;
  const last = draft.lines.at(-1);
  const removable = draft.lines.length > 1 && !last.floors && !last.type && !last.piloti && !last.specialFloors.length;
  return (
    <Dialog open={open} onClose={mandatory ? undefined : handleClose} maxWidth={false}
      aria-labelledby="building-initial-setup-title" slotProps={{ paper: { className: 'gs-shell' } }}>
      <DialogTitle id="building-initial-setup-title">
        <ApartmentOutlinedIcon fontSize="small" />
        {mandatory || !buildings.some(b => b.originalConfig) ? '골구도 최초 설정' : '골구도 설정'}
        <span>{projectName}</span>
        {registering ? <Button color="inherit" disabled={saving} onClick={handleClose}>기본 정보로</Button> :
        mandatory ? <Button color="inherit" disabled={saving} onClick={async () => {
          if (loadFailed || loading || (await confirmAction('입력 중인 내용은 저장되지 않습니다. 최초 설정 안내로 돌아가시겠습니까?'))) onClose();
        }}>안내로 돌아가기</Button> : <IconButton aria-label="골구도 저장 후 닫기" disabled={saving} onClick={handleClose}>
          <CloseRoundedIcon />
        </IconButton>}
      </DialogTitle>
      {loading && <Alert severity="info">골구도를 불러오는 중입니다.</Alert>}
      {error && <Alert severity="error" action={mandatory || registering ? undefined : <Button color="inherit" size="small" disabled={saving} onClick={async () => {
        if (loadFailed || (await confirmAction('저장하지 못한 내용이 사라집니다. 저장하지 않고 닫으시겠습니까?'))) onClose();
      }}>저장하지 않고 닫기</Button>}>{error}</Alert>}
      {draft.unsupported && <Alert severity="warning">이 동은 별도 골구도 형식으로 기존 현장관리에서 수정할 수 있습니다.</Alert>}
      <DialogContent>
        <fieldset className="gs-layout" disabled={locked}>
          <aside aria-label="설정한 동 목록">
            <div className="gs-band">동 목록
              <Button startIcon={<AddRoundedIcon />} onClick={startNew}>동 추가</Button>
            </div>
            <div className="gs-buildings">
              {summaries.map(buildingRow)}
              {!selectedId && buildingRow({ id: null })}
            </div>
            {registering && (selectedId || !sameSetupDraft(draft, newBuildingSetupDraft())) &&
              <Button className="gs-remove-draft" color="error" disabled={locked} onClick={removeDraftBuilding}>선택한 동 삭제</Button>}
          </aside>
          <section aria-label="라인별 설정">
            <div className="gs-band">라인별 설정
              <div className="gs-actions">
                {removable && <Button startIcon={<RemoveRoundedIcon />} onClick={() => changeLineCount(-1)}>빈 라인 삭제</Button>}
                <Button startIcon={<AddRoundedIcon />} disabled={draft.unsupported || draft.lines.length >= 30}
                  onClick={() => changeLineCount(1)}>라인 추가</Button>
              </div>
            </div>
            <fieldset className="gs-edit" ref={editor} disabled={Boolean(draft.unsupported)}>
              <TextField size="small" fullWidth inputRef={nameInput} label="동 명칭" placeholder="예: 101동" value={draft.name}
                onChange={updateDraft('name')} slotProps={{ input: { readOnly: Boolean(draft.originalConfig) }, inputLabel: { shrink: true } }} />
              <Table aria-label="라인별 세대 구성" size="small">
                <TableHead><TableRow>{['라인','최고층','필로티 층','타입','세대수','특수층'].map(title =>
                  <TableCell key={title}>{title}</TableCell>)}</TableRow></TableHead>
                <TableBody>{draft.lines.map((line, index) => (
                  <TableRow key={index} selected={selectedLine === index} tabIndex={0}
                    onClick={() => selectLine(index)} onFocusCapture={() => selectLine(index)}
                    onKeyDown={event => {
                      if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
                        event.preventDefault();
                        selectLine(index);
                      }
                    }}>
                    <TableCell>{index + 1}라인</TableCell>
                    <TableCell>{field(line, index, 'floors', '최고층', '층')}</TableCell>
                    <TableCell>{field(line, index, 'piloti', '필로티 층', '예: 1,2')}</TableCell>
                    <TableCell>{field(line, index, 'type', '타입', '예: 84A')}</TableCell>
                    <TableCell>{number(current?.display.counts[index])}</TableCell>
                    <TableCell><Button aria-label={(index + 1) + '라인 특수층 설정'} onClick={event => {
                      event.stopPropagation(); setSelectedLine(index); setSpecialLine(index);
                      requestAnimationFrame(() => editor.current?.querySelector('.gs-special')?.scrollIntoView({ block: 'nearest' }));
                    }}>설정 ({line.specialFloors.length})</Button></TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
              <div className="gs-note">필로티는 해당 층 번호를 쉼표로 구분해 입력하세요. 예를 들어 1,3은 1층과 3층을 제외합니다.</div>
              <div className="gs-sum">선택한 동 합계 <strong>{number(current?.units)}세대</strong></div>
              {specialLine !== null && selectedLine === specialLine && draft.lines[specialLine] && (
                <section className="gs-special">
                  <div className="gs-band">{specialLine + 1}라인 특수층 설정
                    <Button onClick={() => {
                      updateLine(specialLine, 'specialFloors',
                        [...draft.lines[specialLine].specialFloors, { floor: '', type: '', excluded: false }]);
                      requestAnimationFrame(() => editor.current?.querySelector('.gs-exception:last-of-type input')?.focus());
                    }}>특수층 추가</Button>
                  </div>
                  <p>타입 변경, 세대 제외 또는 이웃한 라인 병합을 설정합니다. 병합은 한쪽 라인에서만 지정해도 됩니다.</p>
                  {draft.lines[specialLine].specialFloors.map((special, index) => (
                    <div className="gs-exception" key={index}>
                      <TextField size="small" label="층" type="number" value={special.floor} onChange={event => updateSpecial(index, 'floor', event.target.value)} />
                      <TextField size="small" label="변경 타입" disabled={special.excluded} value={special.type} onChange={event => updateSpecial(index, 'type', event.target.value)} />
                      <TextField size="small" label="함께 합칠 라인" placeholder="예: 2 또는 2,3" disabled={special.excluded} value={special.mergeLines || ''} onChange={event => updateSpecial(index, 'mergeLines', event.target.value)} />
                      <FormControlLabel control={<Checkbox checked={special.excluded} onChange={event => updateSpecial(index, 'excluded', event.target.checked)} size="small" />} label="세대 제외" />
                      <Button onClick={() => updateLine(specialLine, 'specialFloors', draft.lines[specialLine].specialFloors.filter((_, i) => i !== index))}>삭제</Button>
                    </div>
                  ))}
                  <p>예를 들어 20층 1라인에서 2라인을 지정하면 2001·2002호가 2001호 한 세대로 합쳐집니다. 타입만 같으면 각각의 세대로 유지됩니다.</p>
                </section>
              )}
            </fieldset>
          </section>
          <section aria-label="골구도 미리보기" className="gs-preview">
            <div className="gs-band">
              <span>{showAllBuildings ? '전체' : draft.name.trim()} 골구도</span>
              <FormControlLabel control={<Checkbox size="small" checked={showAllBuildings} onChange={e => setShowAllBuildings(e.target.checked)} />} label="동 전체보기" />
              <strong>{number(showAllBuildings ? total : current?.units)}세대</strong>
            </div>
            {problem && showAllBuildings && <div className="gs-note">{problem}</div>}
            <div className="gs-canvas">
              {previewBuildings.length ? (
                <FittedBuildingPreview key={showAllBuildings ? 'all' : selectedId ?? 'draft'}
                  buildings={previewBuildings} activeId={current?.id} selectedLine={selectedLine}
                  onSelectLine={index => {
                    selectLine(index);
                    editor.current?.querySelectorAll('tbody tr')[index]?.scrollIntoView({ block: 'nearest' });
                  }} />
              ) : <div className="gs-empty"><ApartmentOutlinedIcon/>{problem || '라인 정보를 입력해 주세요.'}</div>}
            </div>
          </section>
        </fieldset>
      </DialogContent>
      <footer>
        <div aria-live="polite">전체 <strong>{allBuildings.length}개 동 · {number(total)}세대</strong></div>
        <span>{registering ? '현장과 골구도를 함께 등록합니다.' :
          mandatory ? '여러 동은 동 추가 후 한 번에 저장하세요.' : '창을 닫으면 변경 내용이 현장에 저장됩니다.'}</span>
        <Button variant="contained" disableElevation disabled={locked || Boolean(draft.unsupported)} onClick={() => saveBuildings()}>
          {saving ? '저장 중…' : registering ? '현장 등록' : mandatory ? '저장 후 시작' : draft.originalConfig ? '수정' : '저장'}
        </Button>
      </footer>
      <DashboardToast key={saveNotice.key} severity="success"
        message={open && saveNotice.open && '저장되었습니다.'}
        onClose={() => setSaveNotice(previous => ({ ...previous, open: false }))} />
    </Dialog>
  );
}
