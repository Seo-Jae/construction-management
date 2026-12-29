import './Signup.css';

// Signup requests and direct registrations share one definition of a site's name and dates.
export default function NewProjectFields({ form, edit, disabled = false, autoFocus = false, children }) {
  const field = (key, label, maxLength) => (
    <label>{label}
      <input type={maxLength ? 'text' : 'date'} value={form[key]} autoComplete="off"
        required={Boolean(maxLength)} maxLength={maxLength} disabled={disabled}
        autoFocus={autoFocus && key === 'contractor'} onChange={e => edit(key, e.target.value)} />
    </label>
  );
  return <>
    <div className="wj-pair">
      {field('contractor', '건설사명', 50)}
      {field('site', '현장명', 80)}
    </div>
    {children}
    <div className="wj-line">
      <b>공사기간 <small>선택</small></b>
      <label className="wj-opt">
        <input type="checkbox" checked={form.later} disabled={disabled}
          onChange={e => edit('later', e.target.checked)} />
        나중에 입력
      </label>
    </div>
    <fieldset className="wj-pair" disabled={form.later || disabled}>
      {field('start', '시작일')}
      {field('end', '종료일')}
    </fieldset>
  </>;
}
