import { useEffect, useState } from 'react';
import PersonSearchOutlined from '@mui/icons-material/PersonSearchOutlined';
import { supabase } from '../supabaseClient';
import { normalizeSearch, pendingCase, totalDays } from '../utils/workforceAttendance.js';
import { WorkforcePanel } from './WorkforceView.jsx';
import './WorkforceReviewPanel.css';

function period(worker) {
  const months = [...worker.months.keys()].sort().map(m => m.slice(2).replace('-', '.'));
  return months.length === 1 ? months[0] : months[0] + ' – ' + months.at(-1);
}

function WorkDays({ worker }) {
  return (
    <details className="wf-review-days">
      <summary>{worker.name} · {worker.job} 출역일 {totalDays(worker.months)}일</summary>
      {[...worker.months].sort(([a], [b]) => a.localeCompare(b)).map(([month, days]) => (
        <div key={month}><b>{month.replace('-', '.')}</b> {[...days].sort((a, b) => a - b).join(', ')}일</div>
      ))}
    </details>
  );
}

function Review({ rows, worker, onSelect, onClose, onSaved }) {
  const [options, setOptions] = useState(null);
  const [query, setQuery] = useState(worker.name);
  const [chosen, setChosen] = useState(null);
  const [create, setCreate] = useState(false);
  const [checked, setChecked] = useState(false);
  const [job, setJob] = useState(worker.job === '미지정' ? '' : worker.job);
  const [memo, setMemo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const site = worker.latestSite;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await supabase.rpc('workforce_review_options_v1', { p_project: site })
          .abortSignal(controller.signal);
        if (error || !data) throw error;
        if (!controller.signal.aborted) setOptions(data);
      } catch {
        if (!controller.signal.aborted) setError('근로자DB를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
      }
    }
    load();
    return () => controller.abort();
  }, [site]);

  const people = options?.workers || [];
  const sameName = person => normalizeSearch(person.name) === normalizeSearch(worker.name);
  const existing = people.filter(sameName);
  const matches = people.filter(p => normalizeSearch(p.name + ' ' + (p.job || '')).includes(normalizeSearch(query)))
    .sort((a, b) => Number(sameName(b)) - Number(sameName(a)));
  const confirm = create ? existing.length > 0 : chosen && !sameName(chosen);
  const ready = options?.canLink && !saving && (create ? options.canCreate && job.trim() : chosen)
    && (!confirm || checked);

  function switchMode(mode) {
    setCreate(mode);
    setChecked(false);
    setError('');
  }

  async function save() {
    if (!ready) return;
    setSaving(true);
    setError('');
    try {
      const { data, error } = await supabase.rpc('workforce_resolve_v1', {
        p_project: site, p_case: pendingCase(worker), p_revision: options.revision,
        p_worker: create ? null : chosen.ref,
        p_new: create ? { job: job.trim(), note: memo.trim(), confirmedDifferent: checked } : null,
      });
      if (error || !data) throw error;
      onSaved(worker.name + ' · ' + worker.job + ' 출역 ' + data.count + '일을 '
        + (create ? '신규 등록한 근로자에게 연결했습니다.' : chosen.name + ' 님에게 연결했습니다.'));
    } catch (e) {
      setError(e?.code === '42501' ? '이 현장의 근로자 연결 권한을 확인해 주세요.'
        : ['40001', 'P0001'].includes(e?.code) && /[가-힣]/.test(e.message) ? e.message
          : '저장 결과를 확인하지 못했습니다. 새로고침 후 연결 상태를 확인해 주세요.');
      setSaving(false);
    }
  }

  return (
    <WorkforcePanel title={'출역 확인 · ' + rows.length + '건'} icon={<PersonSearchOutlined />}
      onClose={() => { if (!saving) onClose(); }}
      actions={<>
        {error && <div role="alert" className="wf-review-error">{error}</div>}
        {options?.canLink && <button type="button" className="wf-review-save" disabled={!ready} onClick={save}>
          {saving ? '저장 중…' : create ? '신규 등록 및 연결' : '연결 저장'}
        </button>}
        {!options?.canLink && !error && <span>{options ? '조회 전용' : '연결 권한 확인 중…'}</span>}
      </>}>
      <div className="wf-review">
        <div className="wf-review-cases" role="group" aria-label="확인할 출역">
          {rows.map(row => <button key={row.key} type="button" disabled={saving}
            aria-pressed={row === worker} onClick={() => onSelect(row.key)}>
            <b>{row.name}</b><span>{row.job}</span><span>{period(row)}</span><b>{totalDays(row.months)}일</b>
            {rows.some(r => r.latestSite !== site) && <small>{row.latestSite}</small>}
          </button>)}
        </div>
        <div>
          <strong>{site}</strong>
          <WorkDays worker={worker} />
          <div className="wf-unmatched">{worker.reason}</div>
        </div>
        {options && !options.canLink && <p>{options.noBook ? '이 현장의 근로자DB가 아직 없습니다.'
          : '연결하려면 출력일보 수정 또는 노임 내역서 관리 권한이 필요합니다.'}</p>}
        {options?.canLink && <>
          <div className="wf-filters" role="group" aria-label="근로자 연결 방법">
            <button type="button" disabled={saving} aria-pressed={!create} onClick={() => switchMode(false)}>기존 근로자 연결</button>
            <button type="button" disabled={!options.canCreate || saving} aria-pressed={create}
              onClick={() => switchMode(true)}>신규 등록</button>
          </div>
          {!create ? <>
            <input type="search" aria-label="근로자DB 성명·직종 검색" placeholder="성명·직종 검색" value={query}
              disabled={saving} onChange={e => { setQuery(e.target.value); setChosen(null); setChecked(false); }} />
            {matches.length ? <div className="wf-review-choices" role="group" aria-label="근로자DB 검색 결과">
              {matches.map(p => <button key={p.ref} type="button" aria-pressed={chosen?.ref === p.ref}
                disabled={saving} onClick={() => { setChosen(p); setChecked(false); }}>
                <b>{p.name}</b><span>{p.job || '직종 미등록'}</span><span>DB {p.dbNo}번</span>
                {p.last && <small>최근 기록 {p.last}</small>}
              </button>)}
            </div> : <p>검색 결과가 없습니다. 검색어를 지우면 전체 명단을 볼 수 있습니다.</p>}
            {!options.canCreate && <p>신규 등록은 노임 내역서 관리 권한이 필요합니다.</p>}
          </> : <>
            <strong>신규 근로자 · {worker.name}</strong>
            <label>직종<input value={job} maxLength={50} onChange={e => setJob(e.target.value)} disabled={saving} /></label>
            <label>비고 (선택)<input value={memo} maxLength={160} onChange={e => setMemo(e.target.value)} disabled={saving} /></label>
            <p>현재 작성 중인 노임 내역서의 근로자DB에 추가합니다. 열어 둔 내역서는 먼저 저장해 주세요.</p>
          </>}
          {confirm && <label className="wf-review-confirm">
            <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} disabled={saving} />
            {create ? '같은 이름으로 등록된 ' + existing.length + '명과 다른 사람입니다.'
              : '출력일보의 ' + worker.name + ' 님과 DB의 ' + chosen.name + ' 님이 같은 사람임을 확인했습니다.'}
          </label>}
          <p>선택한 건의 출역일만 연결합니다. 출력일보와 마감 명세서는 변경되지 않습니다.</p>
        </>}
      </div>
    </WorkforcePanel>
  );
}

export default function WorkforceReviewPanel({ rows, onClose, onSaved }) {
  const [key, setKey] = useState(null);
  const worker = rows.find(w => w.key === key) || rows[0];
  return <Review key={worker.key} worker={worker} rows={rows} onSelect={setKey}
    onClose={onClose} onSaved={onSaved} />;
}
