import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Popover } from '@mui/material';
import Apartment from '@mui/icons-material/Apartment';
import Close from '@mui/icons-material/Close';
import DeleteOutline from '@mui/icons-material/DeleteOutlineRounded';
import Download from '@mui/icons-material/Download';
import ExpandMore from '@mui/icons-material/ExpandMore';
import PrintOutlined from '@mui/icons-material/PrintOutlined';
import Refresh from '@mui/icons-material/Refresh';
import TableChartOutlined from '@mui/icons-material/TableChartOutlined';
import Tune from '@mui/icons-material/Tune';
import Upload from '@mui/icons-material/Upload';
import ViewColumnOutlined from '@mui/icons-material/ViewColumnOutlined';
import BuildingGrid from '../BuildingGrid.jsx';
import useFittedFloors from '../hooks/useFittedFloors.js';
import { buildFloorVisualCells } from '../utils/buildingUnits.js';
import { resolveUnitType } from '../utils/projectUnitTypes.js';
import { optionChanges, optionColors, optionSummary, visibleBuildings } from '../utils/optionSummary.js';
import '../components/ProgressWorkspace.css';
import './OptionWorkspace.css';

const fmt = n => n.toLocaleString('ko-KR');
const count = n => fmt(n) + '세대';
const color = i => optionColors[i % optionColors.length];
const toggle = (list, name) => list.includes(name) ? list.filter(item => item !== name) : [...list, name];

function BuildingPicker({ entries, visible, onApply }) {
  const [anchor, setAnchor] = useState(null);
  const [draft, setDraft] = useState([]);
  const names = entries.map(([name]) => name);
  const selected = visible.map(([name]) => name);
  const label = selected.length === names.length ? '전체 동' :
    selected.length <= 2 ? selected.join(', ') : selected[0] + ' 외 ' + (selected.length - 1) + '개 동';
  return <>
    <span>표시 동</span>
    <button className="pc-btn opt-trigger" aria-label="표시 동" aria-haspopup="dialog"
      title={selected.join(', ')} disabled={!names.length} aria-expanded={Boolean(anchor)}
      onClick={event => { setDraft(selected); setAnchor(event.currentTarget); }}>
      <span>{label}</span><ExpandMore />
    </button>
    <Popover open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
      <section role="dialog" aria-label="표시 동 선택" className="opt-picker">
        <div className="pc-head">표시 동 선택<small className="pc-push">{draft.length} / {names.length}개 동</small></div>
        <div className="opt-inline">
          <button className="pc-btn" onClick={() => setDraft(names)}>전체 선택</button>
          <button className="pc-btn" onClick={() => setDraft([])}>전체 해제</button>
        </div>
        <div className="opt-choices">
          {names.map(name => <label key={name}>
            <input type="checkbox" checked={draft.includes(name)} onChange={() => setDraft(toggle(draft, name))} />{name}
          </label>)}
        </div>
        <div className="pc-foot">
          <button className="pc-btn pc-push" onClick={() => setAnchor(null)}>취소</button>
          <button className="pc-btn pc-primary" disabled={!draft.length} onClick={() => {
            onApply(draft.length === names.length ? null : draft);
            setAnchor(null);
          }}>적용</button>
        </div>
      </section>
    </Popover>
  </>;
}

function Summary({ data, comparison, allOnly, empty }) {
  const { total, withOptions, any, all, shown } = data;
  const rows = comparison
    ? [['전체 세대', total], ['하나 이상', any], ['모두 선택', all], ['해당 없음', total - any]]
    : [['전체 세대', total], ['옵션 보유', withOptions], ['선택 없음', total - withOptions], ['표시 대상', shown]];
  return <div className="opt-summary" aria-label="표시 동 집계">
    {rows.map(([name, n], i) => {
      const highlight = comparison ? i === (allOnly ? 2 : 1) : i === 3;
      return <div key={name} className={highlight ? 'opt-highlight' : ''}>
        <span>{name}</span>
        {i && empty ? <strong>–</strong> : <div><strong>{fmt(n)}</strong> 세대
          {highlight && total > 0 && <b>{(n / total * 100).toFixed(1)}%</b>}</div>}
      </div>;
    })}
  </div>;
}

const Tower = memo(function Tower({ tower, onInspect, active, unitTypeData }) {
  return <BuildingGrid buildingName={tower.building} config={tower.config} readOnly
    unitTypeData={unitTypeData}
    onInspectCell={onInspect} cellDisplayData={tower.cells} progressCompleted={tower.matches}
    selectedCells={active ? new Set([active]) : undefined} />;
});

function FloorPlan({ data, active, onInspect, unitTypeData }) {
  const grid = useRef(null);
  const floors = Math.max(0, ...data.towers.map(tower => Number(tower.config.floors) || 0));
  useFittedFloors(grid, floors);
  useEffect(() => {
    if (active) grid.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  useEffect(() => {
    // Use the full row, not the scrolled viewport, for the A4 landscape print area.
    const fitPrint = () => {
      const row = grid.current;
      if (!row) return;
      const scale = Math.min(1, 1050 / (row.offsetWidth + 6), 710 / (floors * 19 + 280));
      row.closest('.opt-work').style.setProperty('--opt-print-scale', String(scale));
    };
    window.addEventListener('beforeprint', fitPrint);
    return () => window.removeEventListener('beforeprint', fitPrint);
  }, [floors]);
  return <div className="opt-viewport"><div className="opt-towers" ref={grid}>
    {data.towers.map(tower => <Tower key={tower.building} tower={tower}
      active={tower.cells[active] ? active : ''} onInspect={onInspect} unitTypeData={unitTypeData} />)}
  </div></div>;
}

function UnitPanel({ tower, cellKey, doc, options, comparison, onCompare, unitTypeData }) {
  const selected = doc.units[cellKey]?.selectedOptions || [];
  const info = doc.unitInfo[cellKey];
  const code = cellKey.slice(tower.building.length + 1);
  const floor = Math.floor(Number(code) / 100);
  const cell = buildFloorVisualCells(tower.config, floor).find(c => c.type === 'valid' && c.unitCode === code);
  const type = cell && resolveUnitType(tower.config, floor, cell.visualStart,
    unitTypeData[cellKey], info?.unitType);
  const names = comparison ? options : doc.optionNames;
  return <>
    <div className="pc-scroll">
      <div className="opt-unit">
        <strong>{tower.building} {info?.unit || code}호</strong>
        <span>{type && type !== '미지정' ? type + ' 타입' : '타입 미지정'} · 선택 {selected.length}개</span>
      </div>
      <h3>{comparison ? '비교 옵션 내역' : '세대별 선택 내역'}</h3>
      {names.map((name, i) => <div className="opt-line" key={name}>
        <i style={{ background: color(i) }} /><span>{name}</span>
        <b>{selected.includes(name) ? '선택' : '–'}</b>
      </div>)}
      {!comparison && <><h3>표시 옵션</h3>
        <div className="opt-line"><span>{options[0] || '전체 옵션'}</span>
          <b>{(options.length ? selected.includes(options[0]) : selected.length > 0) ? '해당' : '해당 없음'}</b>
        </div></>}
    </div>
    <div className="pc-foot">
      {comparison ? <button className="pc-btn" onClick={onCompare}><Tune />비교 옵션 설정</button> :
        <button className="pc-btn" disabled={!selected.length} onClick={() => onCompare(selected)}>
          <ViewColumnOutlined />이 세대 옵션 비교
        </button>}
    </div>
  </>;
}

function ExcelPanel({ doc, previous, fileName, savedAt, busy, pending, onUpload, onSave, onDiscard, onDownload, entries }) {
  const input = useRef(null);
  const selected = Object.values(doc.units);
  const selections = selected.reduce((sum, row) => sum + row.selectedOptions.length, 0);
  const changes = useMemo(() => previous ? optionChanges(previous, doc) : [], [previous, doc]);
  return <>
    <div className="pc-scroll">
      <h3>전체 동 엑셀 작업</h3>
      <p>표시 동과 관계없이 현장 전체를 내려받고 저장합니다.</p>
      <div className="opt-inline">
        <button className="pc-btn" disabled={busy || !entries.length} onClick={onDownload}><Download />양식 다운로드</button>
        <button className="pc-btn" disabled={busy || !entries.length} onClick={() => input.current.click()}><Upload />엑셀 업로드</button>
        <input ref={input} type="file" accept=".xlsx" hidden onChange={onUpload} />
      </div>
      <h3>{pending ? '저장 전 미리보기' : '등록 현황'}</h3>
      <div className="opt-line">등록 동<b>{entries.length}개 동</b></div>
      <div className="opt-line">등록 옵션<b>{doc.optionNames.length}개</b></div>
      <div className="opt-line">옵션 보유<b>{count(selected.length)}</b></div>
      <div className="opt-line">선택 건수<b>{fmt(selections)}건</b></div>
      {fileName && <p>{fileName}</p>}
      {savedAt && !pending && <p>최근 저장 {new Date(savedAt).toLocaleString('ko-KR')}</p>}
      {pending && <>
        <div className="opt-line">연결 확인<b>{count(Object.keys(doc.unitInfo).length)}</b></div>
        <h3>변경 세대<small>{count(changes.length)}</small></h3>
        {changes.map(({ key, added, removed, renamed }) => <div className="opt-change" key={key}>
          <b>{key.replace(/-(\d+)$/, ' $1호')}</b>
          {added.length > 0 && <span>추가 · {added.join(', ')}</span>}
          {removed.length > 0 && <span>해제 · {removed.join(', ')}</span>}
          {renamed && <span>동·호·타입 정보 변경</span>}
        </div>)}
      </>}
    </div>
    <div className="pc-foot">
      {pending && <button className="pc-btn" disabled={busy} onClick={onDiscard}>업로드 취소</button>}
      <button className="pc-btn pc-primary" disabled={busy || !pending} onClick={() => onSave()}>저장</button>
    </div>
  </>;
}

function ComparePanel({ doc, counts, options, onOptions, onSave, busy, pending, confirm }) {
  const [name, setName] = useState('');
  const presets = doc.comparisonPresets;
  const existing = presets.find(item => item.name.toLowerCase() === name.trim().toLowerCase());
  const locked = busy || pending;
  const submit = () => {
    const save = async () => {
      if (await onSave({ name, optionNames: options })) setName('');
    };
    if (existing) confirm('같은 이름의 묶음을 현재 구성으로 변경할까요?', '변경', save);
    else save();
  };
  return <div className="pc-scroll">
    <h3>등록 {doc.optionNames.length}개 · 최대 {optionColors.length}개 비교<small>선택 세대</small></h3>
    {doc.optionNames.map(item => {
      const i = options.indexOf(item);
      return <label className="opt-line" key={item}>
        <input type="checkbox" aria-label={item} checked={i >= 0}
          disabled={i < 0 && options.length >= optionColors.length}
          onChange={() => onOptions(toggle(options, item))} />
        <i style={{ background: i < 0 ? '#e1e9f1' : color(i) }} />
        <span>{item}</span><b>{fmt(counts.get(item))}</b>
      </label>;
    })}
    {doc.optionNames.length > optionColors.length && <p>비교 옵션은 한 번에 최대 6개까지 선택할 수 있습니다.</p>}
    <h3>비교 구성 저장</h3>
    <div className="opt-inline">
      <input type="text" placeholder="묶음 이름" aria-label="묶음 이름" value={name} maxLength={60}
        onChange={event => setName(event.target.value)} />
      <button className="pc-btn pc-primary" disabled={locked || !name.trim() || !options.length} onClick={submit}>저장</button>
    </div>
    {pending && <p>엑셀 작업에서 업로드한 내용을 먼저 저장해 주세요.</p>}
    <h3>저장한 묶음<small>{presets.length}개</small></h3>
    {!presets.length && <p>저장한 묶음이 없습니다.</p>}
    {presets.map(item => <div key={item.id} className="opt-line">
      <button className="opt-load" title={item.optionNames.join(' · ')} onClick={() => {
        onOptions(item.optionNames);
        setName(item.name);
      }}>
        {item.name}
        <span>{item.optionNames.map((option, i) => <i key={option} style={{ background: color(i) }} />)}</span>
      </button>
      <button className="pc-btn" aria-label={item.name + ' 삭제'} disabled={locked}
        onClick={() => confirm('‘' + item.name + '’ 묶음을 삭제할까요?', '삭제', () => onSave({ id: item.id }))}>
        <DeleteOutline />
      </button>
    </div>)}
  </div>;
}

export default function OptionWorkspace(props) {
  const { doc, entries, comparison, busy, pending, error, onNavigate, projectName, onRefresh } = props;
  const [buildings, setBuildings] = useState(null);
  const [filter, setFilter] = useState('');
  const [chosen, setChosen] = useState(null);
  const [allOnly, setAllOnly] = useState(false);
  const [side, setSide] = useState({ selection: '', comparison: 'settings', detail: '' });
  const detail = side.detail;
  const [dialog, setDialog] = useState(null);
  const mode = comparison ? 'comparison' : 'selection';
  const visible = useMemo(() => visibleBuildings(entries, buildings), [entries, buildings]);
  const names = doc.optionNames;
  const options = useMemo(() => {
    if (!comparison) return names.includes(filter) ? [filter] : [];
    return chosen === null ? names.slice(0, 3) : chosen.filter(name => names.includes(name));
  }, [names, chosen, comparison, filter]);
  const data = useMemo(() => optionSummary(visible, doc, options, comparison, allOnly),
    [visible, doc, options, comparison, allOnly]);
  const tower = data.towers.find(item => item.cells[detail]);
  const active = side[mode] === 'unit' && tower ? detail : '';
  const panel = side[mode] === 'unit' && !active ? '' : side[mode];
  const noOptions = !names.length;
  const empty = comparison && !options.length;
  const setPanel = value => setSide(prev => ({ ...prev, [mode]: value }));
  const inspect = useCallback(key => {
    setSide(prev => ({ ...prev, detail: key, [mode]: prev[mode] === 'unit' && prev.detail === key ? '' : 'unit' }));
  }, [mode]);
  const compare = selected => {
    if (selected) {
      const first = options.length && selected.includes(options[0]) ? options[0] : '';
      setChosen((first ? [first, ...selected.filter(name => name !== first)] : selected).slice(0, optionColors.length));
      setAllOnly(false);
    }
    setSide(prev => ({ ...prev, comparison: selected ? 'unit' : 'settings' }));
    onNavigate('option-comparison');
  };
  const confirm = (message, action, proceed) => setDialog({ message, action, proceed });
  const refresh = () => pending
    ? confirm('저장하지 않은 업로드 내용을 버리고 다시 불러올까요?', '새로고침', onRefresh)
    : onRefresh();
  const legend = comparison ? options : [options[0] || '전체 옵션'];
  const panelTitle = { excel: '엑셀 작업', settings: '비교 옵션 설정', unit: '세대 상세' }[panel];
  const valid = !error && Boolean(entries.length);

  return <div className="pc-work opt-work" aria-busy={busy}>
    <div className="pc-toolbar">
      <BuildingPicker entries={entries} visible={visible} onApply={next => {
        setBuildings(next);
        if (panel === 'unit') setPanel('');
      }} />
      {comparison ? <label>표시 기준
        <select className="pc-btn" value={allOnly ? 'all' : 'any'} onChange={e => setAllOnly(e.target.value === 'all')}>
          <option value="any">하나 이상 선택</option><option value="all">모두 선택</option>
        </select>
      </label> : <label>표시 옵션
        <select className="pc-btn" value={options[0] || ''} disabled={noOptions} onChange={e => setFilter(e.target.value)}>
          <option value="">전체 옵션</option>
          {names.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>}
      <div className="pc-tools pc-push">
        {pending && <button className="pc-btn opt-pending" onClick={() => comparison ?
          onNavigate('option-selection-status') : setPanel('excel')}>저장 전</button>}
        <small>등록 옵션 {names.length}개{comparison && ' · 선택 ' + options.length + '개'}</small>
        {comparison ? <>
          <button className="pc-btn" aria-pressed={panel === 'settings'} disabled={!valid}
            onClick={() => setPanel(panel === 'settings' ? '' : 'settings')}><Tune />비교 옵션 설정</button>
          <button className="pc-btn" aria-label="A4 가로 인쇄" title="A4 가로 인쇄" disabled={!valid || empty || busy}
            onClick={() => window.print()}><PrintOutlined /></button>
        </> : <>
          <button className="pc-btn" aria-pressed={panel === 'excel'} disabled={!valid}
            onClick={() => setPanel(panel === 'excel' ? '' : 'excel')}><TableChartOutlined />엑셀 작업</button>
          <button className="pc-btn pc-primary" onClick={() => compare()}><ViewColumnOutlined />옵션별 비교</button>
        </>}
        <button className="pc-btn" aria-label="새로고침" title="새로고침" disabled={busy} onClick={refresh}><Refresh /></button>
      </div>
    </div>
    <Summary data={data} comparison={comparison} allOnly={allOnly} empty={empty || Boolean(error)} />
    <div className="opt-body">
      <section className="pc-card pc-grid">
        <div className="pc-head"><Apartment /><span className="opt-print">{projectName} · {comparison ? '옵션별 비교' : '옵션현황(선택)'} · </span>
          세대별 골구도
          <small className="pc-push">{visible.length === entries.length ? '전체 ' : '선택 '}{visible.length}개 동 · {count(data.total)}</small>
        </div>
        {valid && !empty && !noOptions && <div className="pc-legend">
          {legend.map((name, i) => <span key={name}>
            <i style={{ background: color(i), borderColor: color(i) }} />{name}
            <b>{count(options.length ? data.counts.get(name) : data.withOptions)}</b>
          </span>)}
          {!comparison && <span><i />해당 없음</span>}
        </div>}
        {!valid ? <div className="pc-message">{error || '이 현장에 등록된 동이 없습니다.'}</div> :
          <FloorPlan key={visible.map(([name]) => name).join('|')} data={data} active={active}
            unitTypeData={props.unitTypeData} onInspect={inspect} />}
        <div className="pc-foot">
          {busy ? <span role="status">옵션 자료를 처리하고 있습니다.</span> :
            noOptions ? <>등록된 옵션이 없습니다.
              <button className="pc-btn" onClick={() => comparison ? onNavigate('option-selection-status') : setPanel('excel')}>
                {comparison ? '옵션현황(선택)' : '엑셀로 등록'}
              </button></> :
            empty ? <button className="pc-btn" onClick={() => setPanel('settings')}>비교할 옵션 선택</button> :
            comparison ? '왼쪽부터 범례 순서 · ' + (allOnly ? '모두 선택' : '하나 이상 선택') : '표시 대상 / 전체 세대'}
          {!empty && valid && <b className="pc-push">총 {count(data.shown)}</b>}
        </div>
      </section>
      {panel && valid && <aside className="pc-card opt-side" aria-label={panelTitle}>
        <div className="pc-head">{panelTitle}
          <button className="pc-btn pc-push" aria-label="패널 닫기" onClick={() => setPanel('')}><Close /></button>
        </div>
        {panel === 'excel' && <ExcelPanel {...props} />}
        {panel === 'settings' && <ComparePanel {...props} counts={data.counts} options={options} onOptions={setChosen} confirm={confirm} />}
        {active && <UnitPanel tower={tower} cellKey={active} doc={doc} comparison={comparison}
          unitTypeData={props.unitTypeData}
          options={options} onCompare={comparison ? () => setPanel('settings') : compare} />}
      </aside>}
    </div>
    <Dialog open={Boolean(dialog)} onClose={() => setDialog(null)} aria-labelledby="opt-confirm">
      {dialog && <>
        <DialogTitle id="opt-confirm">{dialog.action} 확인</DialogTitle>
        <DialogContent className="opt-confirm"><p>{dialog.message}</p></DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={() => setDialog(null)}>취소</Button>
          <Button variant="contained" onClick={() => { setDialog(null); dialog.proceed(); }}>{dialog.action}</Button>
        </DialogActions>
      </>}
    </Dialog>
  </div>;
}
