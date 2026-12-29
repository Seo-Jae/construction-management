import { dailyApprovalTitles } from '../utils/dailyReportNotes.js';

export default function DailyApproval({ writer }) {
  return <div className="daily-approval" role="group" aria-label="결재">
    <strong>결<br />재</strong>
    {dailyApprovalTitles(writer).map((label, index) =>
      <strong key={index} title={label}>{label}</strong>)}
    <span title={writer?.name}>{writer?.name}</span>
    <span /><span /><span />
  </div>;
}
