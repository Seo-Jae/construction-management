import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';

const shortDate = date => date.slice(5).replace('-', '.');

export default function FieldWeekHeader({
  title, icon, start, end, onMove, isCurrent, detailLabel, onDetail, disabled,
  actionLabel, actionIcon, onAction, actionActive, canView, active,
}) {
  return <header className="field-panel-head field-week-head">
    <h2>
      <button type="button" className="field-heading-link" onClick={onDetail} disabled={disabled && !active}
        aria-expanded={active}>{icon}{title}</button>
    </h2>
    <div className="field-week-nav" role="group" aria-label={title + ' 주간 선택'}>
      <button type="button" aria-label={title + ' 이전 주'} disabled={!canView}
        onClick={() => onMove(-1)}><ChevronLeftIcon /></button>
      <span>{shortDate(start)} – {shortDate(end)}</span>
      <button type="button" aria-label={title + ' 다음 주'} disabled={!canView || isCurrent}
        onClick={() => onMove(1)}><ChevronRightIcon /></button>
    </div>
    <button type="button" className="field-detail-link" onClick={onDetail}
      aria-expanded={active} disabled={disabled && !active}>{detailLabel}</button>
    <button type="button" className="field-week-action" title={actionLabel} aria-label={actionLabel}
      disabled={!canView} aria-expanded={actionActive} onClick={onAction}>{actionIcon}</button>
  </header>;
}
