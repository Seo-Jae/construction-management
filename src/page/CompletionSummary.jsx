import { useWorkLoading } from '../hooks/useWorkLoading.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Close, Download, Print, Refresh, TableChartOutlined, ViewSidebarOutlined, Apartment } from '@mui/icons-material';
import ExcelJS from 'exceljs';
import { useProcessLabel } from '../contexts/ProcessLabels.jsx';
import { reportingProcesses } from '../utils/projectProcesses.js';
import { useDashboardToast } from '../contexts/DashboardToast.js';
import { supabase } from '../supabaseClient';
import { collectCompletions, completionTotals, dailyTargets, koreaDateKey, makePeriods } from '../utils/completionSummary.js';
import { DAILY_COMPLETION_PRINT_CSS, prepareDailyCompletionPrint, clearDailyCompletionPrint } from '../utils/dailyCompletionPrint.js';
import '../components/ProgressWorkspace.css';

const modes = {
  daily: { name: '일별', unit: '일', previous: '전일', choices: [7, 14, 30, 60, 90] },
  weekly: { name: '주별', unit: '주', previous: '전주', choices: [6, 8, 12, 18, 26] },
  monthly: { name: '월별', unit: '개월', previous: '전월', choices: [6, 12, 18, 24] },
};
const fmt = n => n.toLocaleString('ko-KR');
const rate = row => row.total ? row.completed / row.total : 0;
const percent = row => (rate(row) * 100).toFixed(1) + '%';
const targetHeaders = ['목표량', '목표완료', '목표잔여', 'D-day'];

async function queryPages(query, signal) {
  const result = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await query().range(start, start + 999).abortSignal(signal);
    if (error) throw error;
    result.push(...data);
    if (data.length < 1000) return result;
  }
}

function useCompleted(projectName, options, daily, version) {
  const [result, setResult] = useState(null);
  const key = JSON.stringify(options);
  const request = JSON.stringify([key, projectName, daily, version]);
  useEffect(() => {
    const controller = new AbortController();
    const names = JSON.parse(key);
    if (!names.length) return;
    const rows = queryPages(() => supabase.from('unit_progress')
      .select('building,unit,process_type,status,completion_date')
      .eq('project_name', projectName).eq('status', '작업완료').in('process_type', names)
      .order('process_type').order('building').order('unit'), controller.signal);
    const goals = daily ? queryPages(() => supabase.from('progress_targets')
      .select('id,process_type,sequence,target_name,target_date,building_floor_targets,updated_at')
      .eq('project_name', projectName).order('id'), controller.signal).catch(error => {
        if (error.code === '42P01') return [];
        throw error;
      }) : [];
    Promise.all([rows, goals]).then(([records, targets]) => {
      if (!controller.signal.aborted) setResult({ request, records, targets });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ request, records: [], targets: [], error: error.message || '조회 오류' });
    });
    return () => controller.abort();
  }, [projectName, key, daily, request]);
  return result?.request === request ? result : { records: [], targets: [], loading: options.length > 0 };
}

async function exportSheet({ heading, projectName, items, periods, daily, goal, outside, processLabel }) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(heading, { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
  // Retain the original workbook layout even when goal columns are collapsed on screen.
  const name = goal?.name || '선택 차수';
  const headers = ['공정', '전체', '완료', '진도율', '잔여',
    ...(daily ? [name + ' 목표량', name + ' 완료', name + ' 잔여', 'D-day'] : []),
    ...periods.map(p => daily ? p.label + '(' + p.weekday + ')' : p.label), ...(outside ? ['기간 외/날짜 미지정'] : [])];
  sheet.addRow(headers);
  for (const row of items) {
    sheet.addRow([processLabel(row.name), row.total, row.completed, (rate(row) * 100).toFixed(2) + '%',
      row.remaining, ...(daily ? row.target || ['', '', '', ''] : []), ...row.counts, ...(outside ? [row.outside] : [])]);
  }
  headers.forEach((text, i) => { sheet.getColumn(i+1).width = i === 0 ? 22 : Math.max(12, text.length * 1.8 + 3); });
  sheet.eachRow((row, i) => {
    row.height = i === 1 ? 24 : 21;
    row.eachCell((cell, j) => {
      cell.font = { name: '맑은 고딕', size: 10, bold: i === 1, color: { argb: i === 1 ? 'FFFFFFFF' : 'FF173651' } };
      cell.alignment = { vertical: 'middle', horizontal: j === 1 ? 'left' : 'center' };
      if (i === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF205F93' } };
      if (typeof cell.value === 'number') cell.numFmt = '#,##0';
    });
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  link.download = heading + '_' + projectName + '_' + periods[0].key + '.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

function CompletionDetail({ row, period, before, config, label, onClose, onOpenGrid }) {
  const bucket = row.buckets.get(period.key);
  const count = bucket?.count || 0;
  const difference = count - (row.buckets.get(before.key)?.count || 0);
  const buildings = [...(bucket?.buildings || [])].sort(([a], [b]) => String(a).localeCompare(String(b), 'ko', { numeric: true }));
  const max = Math.max(1, ...buildings.map(([, value]) => value));
  return <aside className="pc-card pc-detail" aria-label={config.name + ' 완료 상세'}>
    <div className="pc-head"><ViewSidebarOutlined />{config.name} 완료 상세
      <button className="pc-btn pc-push" aria-label="상세 닫기" onClick={onClose}><Close /></button>
    </div>
    <div className="pc-detail-content">
      <div className="pc-pair"><b>{label}</b><span>{period.title}</span></div>
      <strong>{fmt(count)}세대 완료</strong>
      <div className="pc-pair">{config.previous} 대비<b>{difference > 0 ? '+' : ''}{fmt(difference)}세대</b></div>
      <section><b>동별 완료 세대</b>
        {!count && <p>이 기간에 완료된 세대가 없습니다.</p>}
        {buildings.map(([name, value]) => <div className="pc-building-count" key={name}>
          <span>{name}</span><div className="pc-bar"><i style={{ width: value / max * 100 + '%' }} /></div><b>{fmt(value)}</b>
        </div>)}
      </section>
      <div className="pc-pair">전체 진척률<b>{percent(row)}</b></div>
      <div className="pc-bar"><i style={{ width: percent(row) }} /></div>
      <div className="pc-pair">잔여 세대<b>{fmt(row.remaining)}세대</b></div>
      {onOpenGrid && <button className="pc-btn" onClick={() => onOpenGrid(row.name)}><Apartment />골구도 보기</button>}
    </div>
  </aside>;
}

export default function CompletionSummary({ mode, projectName, processOptions: active = [], visibleProcesses = active, buildingConfigs, onOpenGrid }) {
  const processLabel = useProcessLabel();
  const toast = useDashboardToast();
  const config = modes[mode];
  const heading = config.name + ' 완료 집계';
  const [version, setVersion] = useState(0);
  const [offset, setOffset] = useState(0);
  const [count, setCount] = useState(config.choices[0]);
  const [filter, setFilter] = useState(null);
  const [goalId, setGoalId] = useState('');
  const [selection, setSelection] = useState(null);
  const [open, setOpen] = useState(true);
  const [exporting, setExporting] = useState(false);
  const table = useRef(null);
  const today = koreaDateKey();
  const { records, targets, loading, error } = useCompleted(projectName, visibleProcesses, mode === 'daily', version);
  useWorkLoading(loading);
  const processOptions = useMemo(() => reportingProcesses(active, visibleProcesses, records),
    [active, visibleProcesses, records]);
  const goals = useMemo(() => dailyTargets(targets, buildingConfigs, today), [targets, buildingConfigs, today]);
  const goal = goals.find(g => g.id === goalId);
  const periods = makePeriods(mode, count + 1, today, offset);
  const visible = periods.slice(0, count);
  const exportGoal = goal || goals[0];
  const rows = useMemo(() => collectCompletions(buildingConfigs, processOptions, records, mode, exportGoal),
    [buildingConfigs, processOptions, records, mode, exportGoal]);
  const { items, total } = completionTotals(rows.filter(r => !filter || filter.includes(r.name)), visible);
  const outside = mode !== 'daily' && total.outside > 0;
  const selected = items.find(r => r.name === selection?.name) || items.find(r => r.counts[0]) || items[0];
  const index = selection?.index < count ? selection.index : 0;
  const ready = !loading && !error && !!items.length;
  const interval = mode === 'weekly' ? visible.at(-1).title.split(' ~ ')[0] + ' ~ ' + visible[0].title.split(' ~ ')[1]
    : visible.at(-1).title + ' ~ ' + visible[0].title;
  const description = [projectName, interval,
    goal && goal.name + ' ' + goal.date, '단위 세대'].filter(Boolean).join(' · ');
  function choose(name, i) {
    setOpen(!(open && selected?.name === name && i === index));
    setSelection({ name, index: i });
  }
  useEffect(() => {
    const prepare = () => prepareDailyCompletionPrint(table.current, description, heading);
    const escape = event => {
      if (event.key === 'Escape' && event.target.tagName !== 'SELECT') setOpen(false);
    };
    window.addEventListener('beforeprint', prepare);
    window.addEventListener('afterprint', clearDailyCompletionPrint);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('beforeprint', prepare);
      window.removeEventListener('afterprint', clearDailyCompletionPrint);
      window.removeEventListener('keydown', escape);
      clearDailyCompletionPrint();
    };
  }, [description, heading]);
  async function download() {
    setExporting(true);
    try {
      await exportSheet({ heading, projectName, items, periods: visible, daily: mode === 'daily', goal: exportGoal, outside, processLabel });
    } catch {
      toast('엑셀 파일을 만들지 못했습니다. 다시 시도해 주세요.', 'error');
    } finally {
      setExporting(false);
    }
  }

  return <div className="pc-work pc-summary">
    <style>{DAILY_COMPLETION_PRINT_CSS}</style>
    <div className="pc-toolbar">
      <div className="pc-group">
        <button className="pc-btn" aria-pressed={!filter} onClick={() => setFilter(null)}>전체 공정</button>
        <button className="pc-btn" disabled={loading} aria-pressed={!!filter} onClick={() => setFilter(filter || [...processOptions])}>선택 공정</button>
      </div>
      {!!goals.length && <select aria-label="차수 목표" className="pc-btn" value={goal?.id || ''} onChange={e => setGoalId(e.target.value)}>
        <option value="">차수 목표</option>
        {goals.map(g => <option key={g.id} value={g.id}>{g.name} · {g.dday} ({g.date})</option>)}
      </select>}
      <div className="pc-tools pc-push">
        <button className="pc-btn" aria-label="이전 기간" onClick={() => setOffset(offset + count)}><ChevronLeft /></button>
        <select className="pc-btn" aria-label="표시 기간" value={count} onChange={e => { setCount(+e.target.value); setOffset(0); }}>
          {config.choices.map(n => <option key={n} value={n}>{!offset && '최근 '}{n}{config.unit}</option>)}
        </select>
        <button className="pc-btn" aria-label="다음 기간" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - count))}><ChevronRight /></button>
        {!!offset && <button className="pc-btn" onClick={() => setOffset(0)}>최근</button>}
        <button className="pc-btn" aria-label="새로고침" title="새로고침" disabled={loading} onClick={() => setVersion(v => v+1)}><Refresh /></button>
        <button className="pc-btn" aria-label="인쇄" title="인쇄" disabled={!ready} onClick={() => window.print()}><Print /></button>
        <button className="pc-btn" disabled={!ready || exporting} onClick={download}><Download />{exporting ? '생성 중' : '엑셀 다운로드'}</button>
      </div>
      {filter && <div className="pc-filter">
        <button className="pc-btn" onClick={() => setFilter([...processOptions])}>전체 선택</button>
        <button className="pc-btn" onClick={() => setFilter([])}>전체 해제</button>
        {processOptions.map(name => <label key={name}><input type="checkbox" checked={filter.includes(name)}
          onChange={e => setFilter(e.target.checked ? [...filter, name] : filter.filter(p => p !== name))} />{processLabel(name)}</label>)}
      </div>}
    </div>
    <div className="pc-split">
      <section className="pc-card pc-table-card">
        <div className="pc-head"><TableChartOutlined />{config.name} 완료 세대 <small>{items.length}개 공정</small>
          <small className="pc-push">{mode === 'weekly' && '일요일 ~ 토요일 · '}단위 세대</small>
          <button className="pc-btn" aria-label="상세 보기 전환" aria-expanded={open} onClick={() => setOpen(!open)}><ViewSidebarOutlined /></button>
        </div>
        {!ready ? <div className="pc-message" role="status">{loading ? null : error ?
          '조회 실패 · ' + error : filter ? '표시할 공정을 선택해 주세요.' : '등록된 공정이 없습니다.'}</div> :
          <div className="pc-scroll">
            <table className="pc-table" id="daily-completion-table" ref={table} aria-label={heading}>
              <thead><tr>
                {['공정', '전체', '완료', '진척률', '잔여'].map(name => <th key={name}>{name}</th>)}
                {goal && targetHeaders.map(text => <th key={text}>{text}</th>)}
                {visible.map((p,i) => <th key={p.key} title={p.title} className={!i && !offset ? 'is-today' : ''}>
                  {p.label}{p.weekday && <span data-weekday={p.weekday}>{p.weekday}</span>}
                </th>)}
                {outside && <th title="기간 외 또는 완료일 미지정">기간 외<br/>미지정</th>}
              </tr></thead>
              <tbody>{[...items, total].map(r => {
                const sum = r === total;
                const active = open && selected === r;
                const label = sum ? '공정 합계' : processLabel(r.name);
                return <tr key={sum ? 'total' : 'row-' + r.name} className={sum ? 'pc-total' : active ? 'is-active' : ''}>
                  <th scope="row">{sum ? label : <button onClick={() => choose(r.name, index)}>{label}</button>}</th>
                  <td>{fmt(r.total)}</td><td><b>{fmt(r.completed)}</b></td>
                  <td><div className={'pc-rate' + (rate(r) === 1 ? ' pc-complete' : '')}>
                    <div className="pc-bar"><i style={{ width: percent(r) }} /></div>{percent(r)}
                  </div></td>
                  <td>{fmt(r.remaining)}</td>
                  {goal && (r.target || ['–', '–', '–', '–']).map((n,i) => <td key={i}>{fmt(n)}</td>)}
                  {r.counts.map((n,i) => <td key={visible[i].key} className={active && i === index ? 'is-active' : !i && !offset ? 'is-today' : ''}>
                    {sum ? fmt(n) : <button onClick={() => choose(r.name, i)} title={label + ' · ' + visible[i].title + ' · ' + fmt(n) + '세대'}
                      aria-pressed={active && i === index}>{n ? fmt(n) : '–'}</button>}
                  </td>)}
                  {outside && <td>{fmt(r.outside)}</td>}
                </tr>;
              })}</tbody>
            </table>
          </div>}
        {ready && <div className="pc-foot"><span>{interval}</span>
          <b className="pc-push">기간 합계 {fmt(total.inRange)}건</b></div>}
      </section>
      {ready && open && <CompletionDetail config={config} row={selected} label={processLabel(selected.name)}
        period={periods[index]} before={periods[index+1]} onClose={() => setOpen(false)} onOpenGrid={onOpenGrid} />}
    </div>
  </div>;
}
