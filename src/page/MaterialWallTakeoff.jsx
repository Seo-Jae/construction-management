import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, IconButton, Snackbar } from '@mui/material';
import Close from '@mui/icons-material/Close';
import Refresh from '@mui/icons-material/Refresh';
import SaveOutlined from '@mui/icons-material/SaveOutlined';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ExpandMore from '@mui/icons-material/ExpandMore';
import LayersOutlined from '@mui/icons-material/LayersOutlined';
import TableChartOutlined from '@mui/icons-material/TableChartOutlined';
import { useDraftGuard, useDraftState } from '../hooks/useDraftNavigation';
import { autoLinkWalls, calculateWalls, changeAllocation, changeWallLinks, remainingArea, lengthOptions, markupOptions, matchWallProfile } from '../utils/materialWallTakeoff';
import { loadWallData, saveWallData } from '../utils/materialWallData';
import './MaterialWorkspace.css';
import './MaterialWallTakeoff.css';

const formatter = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 });
const fmt = n => n == null ? '–' : formatter.format(n);
const parts = ['runner', 'stud'];
const names = { runner: '런너', stud: '스터드' };
const title = '자재 실행물량 산출';
const errorMessage = error => ['42501','40001','22023'].includes(error?.code) && /[가-힣]/.test(error.message)
  ? error.message : '처리하지 못했습니다. 네트워크와 현장 접근 권한을 확인해 주세요.';

function ProfileSelect({ label, templates, value, onChange, disabled, batch = false }) {
  return <select aria-label={label} value={value ?? ''} disabled={disabled}
    onChange={event => onChange(event.target.value)}>
    {batch && <option value="" disabled>일위대가 선택</option>}
    {!batch && <option value="">미연결</option>}
    {value && !templates.some(t => t.id === value) && <option value={value} disabled>사용 중지된 일위대가</option>}
    {templates.map(t => <option value={t.id} key={t.id} disabled={!t.valid}>
      {t.label}{!t.valid ? ' · 정미수량 확인' : t.warn ? ' · 규격 확인' : ''}
    </option>)}
  </select>;
}

function SectionDrawing({ stud }) {
  return <svg className="wt-section" viewBox="0 0 102 70" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round">
    <path d="M6 29 52 6 52 29 6 52Z" fill="currentColor" fillOpacity=".55"/>
    <path d="M6 52 52 29 95 40 49 64Z" fill="currentColor" fillOpacity=".13"/>
    <path d="M49 64 95 40 95 17 49 40Z" fill="currentColor" fillOpacity=".3"/>
    <path d="M16 51 61 29M29 55 74 33M54 49 90 30M54 54 90 35" strokeOpacity=".45"/>
    {stud && <path d="M6 29 52 6 62 9 16 32Z M49 40 95 17 85 14 39 37Z" fill="#cee9e6"/>}
    <path d="M6 29V52L49 64V40" strokeWidth="2"/>
  </svg>;
}

const profileLabel = t => t.shape + '형' + (t.double ? ' 더블' : '');
function AllocationEditor({ wall, templates, connect, locked }) {
  const { line, area, allocations, split } = wall;
  const [editing, setEditing] = useState(null);
  const assign = value => connect([line], value);
  const left = remainingArea(area,allocations);
  const add = () => assign([
    ...(split ? allocations : [{ id:wall.id ?? '', area:wall.id ? area : '' }]),
    { id:'', area:split && left > 0 ? left : '' },
  ]);
  const remove = i => {
    const next = allocations.filter((_,idx) => idx !== i);
    assign(next.length === 1 ? next[0].id : next);
  };
  const change = (i,patch) => assign(changeAllocation(allocations, area, i, patch));
  return <div className="wt-alloc">
    <div className="wt-line"><b>{split ? '형번별 면적 배분' : '연결 일위대가'}</b>
      {!locked && <div className="wt-tools">
        {split && <Button variant="outlined" onClick={() => assign('')}>전체 해제</Button>}
        <Button variant="outlined" disabled={!area || allocations.length >= templates.filter(t=>t.valid).length}
          onClick={add}>{split ? '+ 형번 추가' : '면적 나누기'}</Button>
      </div>}
    </div>
    {!split ? <ProfileSelect label="연결 일위대가" value={wall.id} templates={templates} onChange={assign} disabled={locked}/>
      : <>
        <div className="wt-alloc-line"><span>일위대가</span><span className="wt-num">면적 (㎡)</span></div>
        {allocations.map((a,i) => <div className="wt-alloc-line" key={i}>
          <ProfileSelect label={i+1+'번째 형번'} templates={templates.filter(t => t.id===a.id || !allocations.some(x => x.id===t.id))}
            value={a.id} onChange={id => change(i,{id})} disabled={locked} batch/>
          <input aria-label={i+1+'번째 면적'} inputMode="decimal" autoComplete="off"
            value={editing === i || !a.area || a.area === '.' ? a.area : fmt(Number(a.area))}
            disabled={locked} placeholder="0" onFocus={e => { setEditing(i); e.target.select(); }}
            onBlur={() => {
              setEditing(null);
              if (String(a.area).endsWith('.')) change(i,{area:parseFloat(a.area)});
            }}
            onChange={e => {
              const value = e.target.value.replaceAll(',','').replace(/^\./,'0.');
              if (/^\d*(\.\d{0,6})?$/.test(value)) change(i,{area:value});
            }}/>
          {!locked && <IconButton aria-label={i+1+'번째 배분 삭제'} size="small" onClick={() => remove(i)}><Close fontSize="small"/></IconButton>}
        </div>)}
        <div className="wt-line wt-balance"><span>배분 {fmt(area-left)}㎡</span>
          <b className={left ? 'wt-warn' : 'wt-stud'}>{left<0 ? '초과 ' : '잔여 '}{fmt(Math.abs(left))}㎡</b></div>
        {!locked && <small>앞줄 면적을 바꾸면 마지막 줄에 잔여 면적이 채워집니다.</small>}
        {wall.problem && <p role="alert" className="wt-alert">{wall.problem}</p>}
        {wall.entries?.map(e => <section className="wt-breakdown" key={e.id}>
          <div className="wt-line"><b>{profileLabel(e.template)}</b><span>{fmt(e.area)}㎡</span></div>
          {parts.map(k => <div className={'wt-line wt-'+k} key={k}>
            <span>{names[k]} · {fmt(e.template[k].net)} m/㎡</span><b>{fmt(e[k])} m</b></div>)}
          {e.template.warn && <span className="wt-warn">자재 규격 확인 · 주요 자재 반영 제외</span>}
        </section>)}
        {!!wall.entries && <div className="wt-line wt-balance"><b>합계</b><b>런너 {fmt(wall.runner)} m · 스터드 {fmt(wall.stud)} m</b></div>}
      </>}
  </div>;
}

function WallDetails({ result, wall, templates, rate, select, connect, locked }) {
  const template = wall.template;
  const match = matchWallProfile(wall, templates);
  const group = result.summary.find(g => g.items.some(item => item.id === wall.id));
  const index = result.rows.indexOf(wall);
  return <aside className="wt-box wt-detail" aria-label="규격별 산출 상세">
    <header><h2>규격별 산출 상세</h2>
      <IconButton size="small" aria-label="상세 닫기" onClick={() => select(null)}><Close fontSize="small"/></IconButton>
    </header>
    <div className="wt-scroll wt-body">
      <div className="wt-line"><b>{wall.location} · {wall.name}</b><strong>{fmt(wall.area)} ㎡</strong></div>
      <div className="wt-spec">{wall.spec}</div>
      <AllocationEditor {...{wall,templates,connect,locked}}/>
      {wall.area == null && <p className="wt-alert">내역서의 실행수량과 면적 단위를 확인해 주세요.</p>}
      {!template && wall.id && <p className="wt-alert">일위대가가 변경되었습니다. 규격을 다시 선택해 주세요.</p>}
      {wall.area && !wall.split && !wall.id && <p className={match.id ? '' : 'wt-alert'}>
        <b>{match.id ? '연결 가능' : '확인 필요'}</b> · {match.reason}
      </p>}
      {template && <p className={template.warn ? 'wt-alert' : ''}>{template.warn
        ? '확인 필요 · 자재 규격이 일치할 때까지 주요 자재 반영에서 제외됩니다.'
        : match.id === wall.id ? match.reason : '직접 지정한 형번으로 산출합니다.'}</p>}
      {parts.map(key => {
        if (wall.split) return null;
        const item = (template ?? result.estimate?.template)?.[key];
        if (!item) return null;
        const length = template ? wall[key] : wall.area * item.net * (100 + rate) / 100;
        return <section key={key} className={'wt-part wt-' + key}>
          <SectionDrawing stud={key === 'stud'} />
          <div><b>{names[key]} · {template ? profileLabel(template) : '공통 정미 기준'}</b>
            <small>{template ? item.spec.replaceAll('*', '×') : '형번 미지정'}</small></div>
          <div className="wt-line"><span>정미 {fmt(item.net)} m/㎡{rate > 0 && ' · 할증 ' + rate + '%'}</span>
            <strong>{!template && '예상 '}{fmt(length)} m</strong></div>
          {template && item.mismatch && <div className="wt-alert">{item.master
            ? '규격 확인 · 자재 마스터 ' + item.master : '일치하는 자재 마스터를 확인해 주세요.'}</div>}
        </section>;
      })}
      {group && <div className="wt-subtotal">
        <div className="wt-line"><b>{template.shape}형 합계</b><span>{group.lineCount}개 규격 · {fmt(group.area)} ㎡</span></div>
        {parts.map(k => <div key={k} className={'wt-line wt-' + k}><span>{names[k]}</span><b>{fmt(group[k])} m</b></div>)}
      </div>}
    </div>
    <footer><span>{index + 1} / {result.rows.length}</span>
      <Button variant="outlined" startIcon={<ChevronLeft/>} disabled={index <= 0} onClick={() => select(result.rows[index-1].line)}>이전</Button>
      <Button variant="contained" endIcon={<ChevronRight/>} disabled={index + 1 === result.rows.length} onClick={() => select(result.rows[index+1].line)}>다음 규격</Button>
    </footer>
  </aside>;
}

function Metrics({ result, grouped }) {
  const { total, estimate, allArea, linked, rows } = result;
  const preview = !grouped && !linked && estimate;
  return <div className="wt-metrics" aria-live="polite">
    <div>경량벽체 실행면적<strong>{fmt(allArea)} <small>㎡</small></strong></div>
    <div>일위대가 연결<strong>{linked} <small>/ {rows.length}개 규격</small>
      {!!result.review.length && <small className="wt-warn"> · 확인 필요 {result.review.length}</small>}</strong></div>
    {parts.map(k => <div key={k}>{names[k]} {grouped ? '환산 수량' : preview ? '예상 길이' : '연결 소요 길이'}
      <strong className={'wt-' + k}>{fmt(preview ? preview[k] : linked ? total[grouped ? k + 'Count' : k] : null)}
        <small> {grouped ? 'EA' : 'm'}</small></strong></div>)}
  </div>;
}

function WallList({ result, templates, revision, wall, select, connect, locked }) {
  const [selected, setSelected] = useState([]);
  const [batch, setBatch] = useState('');
  const eligible = result.rows.filter(row => row.area || row.id).map(row => row.line);
  const apply = id => {
    connect(selected, id);
    select(selected[0]);
    setSelected([]);
    setBatch('');
  };
  return <section className="wt-box wt-list">
    <header><h2><LayersOutlined fontSize="small"/>경량벽체</h2><span>계약·실행내역서 {revision}회</span>
      {!locked && <div className="wt-tools">
        <b>{selected.length}개 선택</b>
        <ProfileSelect label="일괄 연결 일위대가" templates={templates} batch value={batch} onChange={setBatch} disabled={!selected.length}/>
        <Button variant="outlined" onClick={() => apply(batch)} disabled={!selected.length || !batch}>일괄 연결</Button>
        <Button variant="outlined" onClick={() => apply('')} disabled={!selected.some(line => result.rows.some(row => row.line === line && (row.id || row.split)))}>연결 해제</Button>
      </div>}
    </header>
    <div className="wt-scroll">
      <table aria-label="경량벽체 실행 규격">
        <thead><tr>{!locked && <th className="wt-check"><Checkbox size="small" disabled={!eligible.length}
          checked={selected.length > 0 && selected.length === eligible.length}
          indeterminate={selected.length > 0 && selected.length < eligible.length}
          onChange={e => setSelected(e.target.checked ? eligible : [])}
          slotProps={{ input: { 'aria-label': '전체 선택' } }}/></th>}
          <th>위치</th><th className="wt-left">내역서 규격</th><th className="wt-num">실행 (㎡)</th><th>연결 형번</th>
        </tr></thead>
        <tbody>{result.rows.map(row => {
          const active = wall?.line === row.line;
          const checked = selected.includes(row.line);
          return <tr key={row.line} className={active ? 'wt-current' : checked ? 'wt-checked' : ''}
            onClick={() => select(active ? null : row.line)}>
            {!locked && <td className="wt-check" onClick={e => e.stopPropagation()}>
              <Checkbox size="small" checked={checked} disabled={!row.area && !row.id}
                slotProps={{ input: { 'aria-label': row.line + '번 ' + row.spec + ' 선택' } }}
                onChange={e => setSelected(e.target.checked ? [...selected,row.line] : selected.filter(i => i !== row.line))}/>
            </td>}
            <td>{row.location || '–'}</td>
            <td className="wt-left"><button type="button" aria-expanded={active}>{row.spec || row.name}</button></td>
            <td className="wt-num">{fmt(row.area)}</td>
            <td className={'wt-profiles ' + (result.review.includes(row) ? 'wt-warn' : 'wt-link')}>
              {row.entries ? row.entries.map(e => profileLabel(e.template)).join(' / ') + (row.warn ? ' · 확인 필요' : '')
                : result.review.includes(row) ? '확인 필요' : '연결 가능'}</td>
          </tr>;
        })}</tbody>
        <tfoot><tr><td className="wt-left" colSpan={locked ? 2 : 3}>연결 면적</td>
          <td className="wt-num">{fmt(result.total.area)}</td><td>{result.linked}건</td></tr></tfoot>
      </table>
    </div>
  </section>;
}

function GroupView({ result, draft, edit, goTo, locked }) {
  const [expanded, setExpanded] = useState(result.summary[0]?.key);
  const { summary, total, unlinked } = result;
  const values = item => parts.map(k => <Fragment key={k}>
    <td className={'wt-num wt-' + k}>{fmt(item[k])}</td><td className="wt-num"><b>{fmt(item[k+'Count'])}</b></td>
  </Fragment>);
  return <section className="wt-box wt-groups">
    <header><h2><TableChartOutlined fontSize="small"/>형번별 자재 집계</h2>
      <div className="wt-tools">{parts.map(k => {
        const field = k+'MM';
        return <label key={k}>{names[k]} 길이
          <select disabled={locked} value={draft[field]} onChange={event => edit({ ...draft, [field]: Number(event.target.value) })}>
            {lengthOptions[field].map(mm => <option value={mm} key={mm}>{fmt(mm)} mm</option>)}
          </select>
        </label>;
      })}</div>
    </header>
    <div className="wt-scroll">
      <table aria-label="형번별 소요 길이와 본수">
        <thead><tr><th rowSpan="2" className="wt-left">형번</th><th rowSpan="2">규격 수</th>
          <th rowSpan="2" className="wt-num">실행 (㎡)</th><th colSpan="2" className="wt-runner">런너</th><th colSpan="2" className="wt-stud">스터드</th></tr>
          <tr>{parts.map(k => <Fragment key={k}><th className="wt-num">길이 (m)</th><th className="wt-num">수량 (EA)</th></Fragment>)}</tr>
        </thead>
        <tbody>
          {!summary.length && <tr><td colSpan="7" className="wt-empty">연결된 규격이 없습니다. 규격별 산출에서 일위대가를 선택해 주세요.</td></tr>}
          {summary.map(g => {
            const active = g.key === expanded;
            return <Fragment key={g.key}>
              <tr className={active ? 'wt-current' : ''} onClick={() => setExpanded(active ? null : g.key)}>
                <td className="wt-left"><button type="button" aria-expanded={active}>{active ? <ExpandMore/> : <ChevronRight/>}
                  {g.template.shape}형 {g.template.warn && <span className="wt-warn">규격 확인</span>}</button></td>
                <td>{g.lineCount}건</td><td className="wt-num">{fmt(g.area)}</td>{values(g)}
              </tr>
              {active && <tr><td colSpan="7" className="wt-reasons">
                {g.subtotals.map(t => <div key={t.id}><b>{t.template.label}</b> · {fmt(t.area)}㎡ · 런너 {t.template.runner.net} m/㎡ · 스터드 {t.template.stud.net} m/㎡</div>)}
                {g.items.map(w => <button type="button" key={w.line+":"+w.id} onClick={() => goTo(w.line)}>
                  <span>{w.location} · {w.spec} · <b>{profileLabel(w.template)}</b></span><span>{fmt(w.area)} ㎡</span>
                  <span className="wt-runner">런너 {fmt(w.runner)} m</span><span className="wt-stud">스터드 {fmt(w.stud)} m</span><ChevronRight/>
                </button>)}
              </td></tr>}
            </Fragment>;
          })}
        </tbody>
        {!!summary.length && <tfoot><tr><td className="wt-left">연결 합계</td><td>{result.linked}건</td><td className="wt-num">{fmt(total.area)}</td>{values(total)}</tr></tfoot>}
      </table>
    </div>
    <footer><span>같은 형번은 단일·더블의 길이를 합쳐 한 번만 올림합니다.</span>
      {unlinked.length > 0 && <Button variant="outlined" onClick={() => goTo(unlinked[0].line)}>미집계 {unlinked.length}건 확인</Button>}
    </footer>
  </section>;
}

export default function MaterialWallTakeoff({ projectName, canManage }) {
  const [basis, setBasis] = useState(null);
  const [draft, edit, reset, dirty, commit] = useDraftState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [grouped, setGrouped] = useState(false);
  const [line, select] = useState(null);
  const request = useRef(0);
  const load = useCallback(async () => {
    const token = ++request.current;
    setLoading(true);
    setError('');
    try {
      const next = await loadWallData(projectName);
      if (token !== request.current) return;
      setBasis(next);
      reset(next?.settings ?? null);
      select(next?.walls[0]?.line);
      setGrouped(false);
    } catch (e) {
      if (token === request.current) setError(errorMessage(e));
    } finally {
      if (token === request.current) setLoading(false);
    }
  }, [projectName, reset]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) load(); });
    return () => { active = false; };
  }, [load]);
  const result = useMemo(() => {
    if (!basis) return null;
    const calc = calculateWalls(basis.walls,basis.templates,draft);
    const review = calc.rows.filter(row => row.problem || row.warn ||
      (!row.entries && !matchWallProfile(row,basis.templates).id));
    return { ...calc, review };
  }, [basis,draft]);
  const wall = result?.rows.find(w => w.line === line);
  const save = async () => {
    if (!canManage || saving || !basis) return false;
    const stale = result.unlinked.find(w => w.problem);
    if (stale) {
      select(stale.line); setGrouped(false);
      setToast({ message: stale.problem, tone: 'warning' });
      return false;
    }
    setSaving(true);
    try {
      const counter = await saveWallData(projectName,basis,draft);
      setBasis({ ...basis, counter });
      commit(draft);
      setToast({ message: '규격 연결과 산출 조건을 저장했습니다.', tone: 'success' });
      return true;
    } catch (e) {
      setToast({ message: errorMessage(e), tone: 'error' });
      return false;
    } finally {
      setSaving(false);
    }
  };
  const navigate = useDraftGuard({ title, detail: projectName, dirty, busy: saving, save });
  const connect = (lines,id) => edit(d => ({ ...d, links: changeWallLinks(d.links, lines, id) }));
  const goTo = n => { select(n); setGrouped(false); };
  const autoConnect = () => {
    const links = autoLinkWalls(basis.walls, basis.templates, draft.links);
    const added = Object.keys(links).length - Object.keys(draft.links).length;
    if (added) edit({ ...draft, links });
    if (result.review.length) goTo(result.review[0].line);
    setToast({ tone: added ? 'success' : 'info', message: added
      ? added + '개 규격을 연결했습니다. 산출 설정을 저장하면 실행물량에 반영됩니다.'
      : '추가로 자동 연결할 규격이 없습니다. 기존 연결을 유지합니다.' });
  };
  const locked = !canManage || saving;
  const warnings = result?.summary.filter(g => g.template.warn).map(g => g.template.shape + '형');
  return <Box className="mat-work wt">
    <header className="mat-top">
      <h1>{title}</h1>
      <div className="mat-segment">
        <Button variant="outlined" aria-pressed={!grouped} onClick={() => setGrouped(false)}>규격별 산출</Button>
        <Button variant="outlined" aria-pressed={grouped} onClick={() => setGrouped(true)}>자재별 집계</Button>
      </div>
      <div className="mat-actions">
        {draft && <label>공통 할증
          <select value={draft.rate} disabled={locked || loading} onChange={e => edit({ ...draft, rate: Number(e.target.value) })}>
            {markupOptions.map(rate => <option key={rate} value={rate}>{rate}%</option>)}
          </select>
        </label>}
        {canManage && basis && <Button variant="outlined" disabled={locked || loading || !!error} onClick={autoConnect}>자동 연결</Button>}
        <IconButton aria-label="실행내역서와 일위대가 새로고침" disabled={saving || loading} onClick={() => navigate(load)}><Refresh/></IconButton>
        {canManage ? <Button startIcon={<SaveOutlined/>} variant="contained" onClick={save} disabled={saving || loading || !dirty}>
          {saving ? '저장 중' : '산출 설정 저장'}</Button> : <span>조회 전용</span>}
      </div>
    </header>
    {loading ? <div className="wt-empty"><CircularProgress size={24}/></div> :
      error ? <Alert severity="error" action={<Button onClick={load}>다시 조회</Button>}>{error}</Alert> :
      !basis ? <Alert severity="info">이 현장의 계약·실행내역서에 경량벽체 규격이 없습니다.</Alert> :
      <>
        <Metrics result={result} grouped={grouped}/>
        {!basis.templates.some(t => t.valid) && <Alert severity="warning">벽체 일위대가에 런너와 스터드의 정미수량 및 단위(m)가 필요합니다.</Alert>}
        {grouped ? <GroupView {...{ result,draft,edit,goTo,locked }}/> :
          <div className={'wt-split' + (wall ? ' wt-open' : '')}>
            <WallList {...{ result,wall,select,connect,locked }} templates={basis.templates} revision={basis.revision}/>
            {wall && <WallDetails key={wall.line} {...{ result,wall,select,connect,locked }} templates={basis.templates} rate={draft.rate}/>}
          </div>}
        <div className="wt-notes">
          {warnings.length > 0 && <b className="wt-warn">자재 마스터 규격 확인 · {warnings.join(', ')}</b>}
          {result.estimate && <span>전체 면적 예상량 · 런너 {fmt(result.estimate.runner)} m · 스터드 {fmt(result.estimate.stud)} m (공통 정미수량 기준)</span>}
          {result.review.length > 0 && <button className="wt-review" onClick={() => {
            const index = result.review.indexOf(wall);
            goTo(result.review[(index+1)%result.review.length].line);
          }}>확인 필요 {result.review.length}건 보기</button>}
          <span>저장 시 일치하는 주요 자재에 본수를 반영합니다. 직접 입력한 수량과 제외 자재는 유지합니다.</span>
        </div>
      </>}
    <Snackbar open={!!toast} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      autoHideDuration={4500} onClose={() => setToast(null)}>
      <Alert severity={toast?.tone ?? 'info'} variant="filled" onClose={() => setToast(null)}>{toast?.message}</Alert>
    </Snackbar>
  </Box>;
}
