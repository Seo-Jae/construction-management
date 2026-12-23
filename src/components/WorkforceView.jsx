import { useEffect } from 'react';
import { Autocomplete, IconButton, TextField } from '@mui/material';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Close from '@mui/icons-material/Close';
import KoreanMonthSelect from './KoreanMonthSelect.jsx';
import { normalizeSearch } from '../utils/workforceAttendance.js';
import './WorkforceView.css';

export function WorkforceTitle({ title, project, children }) {
  return (
    <header className="erp-heading erp-page-heading wf-title">
      <h1>{title}</h1>
      <span>내장공사</span>
      <span className="wf-project" title={project}>{project}</span>
      <div className="wf-period">{children}</div>
    </header>
  );
}

export function WorkforceCounts({ counts, filtered = false, onReview, reviewOpen, children }) {
  const { people, database, contract, registrations, pending } = counts;
  return (
    <div className="wf-metrics" title={`근로자DB ${database}명 · 현장 계약 등록부 ${contract}명${pending ? ' · 미확인 건은 실인원에서 제외하고 출역일수에 포함합니다.' : ''}`}>
      {filtered && <b>조회 결과</b>}
      {pending ? '확인된 실인원' : '실인원'} <strong>{people.toLocaleString()}명</strong>
      <span>직종별 등록 <b>{registrations.toLocaleString()}건</b></span>
      {!!pending && (onReview
        ? <button type="button" className="wf-review-trigger" aria-expanded={reviewOpen} onClick={onReview}>
          확인 필요 {pending.toLocaleString()}건
        </button>
        : <span className="wf-unmatched">확인 필요 {pending.toLocaleString()}건</span>)}
      {children}
    </div>
  );
}

export function WorkerName({ worker }) {
  return <>
    {worker.name}{worker.suffix && <span className="wf-db-no" title="근로자DB 등록 순번">{worker.suffix}</span>}
    {worker.reason && <span className="wf-unmatched" title={worker.reason} aria-label={worker.reason}> *</span>}
  </>;
}

export function WorkforceMonth({ value, onChange }) {
  const move = delta => {
    const [year, month] = value.split('-').map(Number);
    const next = new Date(year, month - 1 + delta, 1);
    onChange(next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0'));
  };
  return (
    <>
      <IconButton size="small" aria-label="이전 달" onClick={() => move(-1)}><ChevronLeft /></IconButton>
      <KoreanMonthSelect value={value} variant="standard" onChange={event => onChange(event.target.value)}
        sx={{ width: 134, '& .MuiInputBase-input': { textAlign: 'center', fontWeight: 700 },
          '& .MuiInput-root::before, & .MuiInput-root::after': { display: 'none' } }} />
      <IconButton size="small" aria-label="다음 달" onClick={() => move(1)}><ChevronRight /></IconButton>
    </>
  );
}

export function WorkerSearch({ label, value, options, onChange }) {
  return (
    <Autocomplete freeSolo openOnFocus size="small" options={options} inputValue={value}
      onInputChange={(_, text) => onChange(text)}
      onChange={(_, text) => onChange(text || '')}
      filterOptions={(list, state) => {
        const keyword = normalizeSearch(state.inputValue);
        return list.filter(text => normalizeSearch(text).includes(keyword)).slice(0, 10);
      }}
      renderInput={params => <TextField {...params} placeholder={label}
        slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps?.htmlInput, 'aria-label': label } }} />}
    />
  );
}

export function WorkforcePanel({ title, icon, onClose, children, actions }) {
  useEffect(() => {
    function escape(event) {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('.MuiModal-root')) onClose();
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);
  return (
    <aside className="wf-card wf-panel" aria-label={title}>
      <header className="wf-head">{icon}<h2>{title}</h2>
        <IconButton size="small" className="wf-end" onClick={onClose} aria-label="상세 닫기"><Close /></IconButton>
      </header>
      <div className="wf-panel-body">{children}</div>
      {actions && <footer className="wf-actions">{actions}</footer>}
    </aside>
  );
}

export function WorkforceFilters({ label, options, value, onChange, unit = '' }) {
  return (
    <div className="wf-filters" role="group" aria-label={label}>
      {options.map(([id, name, count]) => (
        <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>
          {name} <strong>{count.toLocaleString()}{unit}</strong>
        </button>
      ))}
    </div>
  );
}
