import { savedWeeklyHighlights, WEEKLY_SECTIONS } from '../utils/weeklyReportForm.js';

export function WeeklyProgress({ stats, loading = false, showCounts = false }) {
  return (
    <table className="wr-progress" aria-label="공정 현황" aria-busy={loading}>
      <thead><tr><th>공종명</th><th>진도율</th><th>금주량</th></tr></thead>
      <tbody>
        {stats.map(row => (
          <tr key={row.processType}>
            <th scope="row">{row.label || row.processType}</th>
            <td title={row.progressText}>
              {showCounts && row.progressText || (row.percentage == null ? row.progressText : row.percentage + '%')}
            </td>
            <td className={row.weeklyAmount > 0 ? 'has-quantity' : ''}>
              {row.weeklyAmount ? Number(row.weeklyAmount).toLocaleString() + '세대' : '–'}
            </td>
          </tr>
        ))}
        {!stats.length && <tr><td colSpan={3} className="wr-empty">{loading ? '공정 조회 중…' : '선택된 공종이 없습니다.'}</td></tr>}
      </tbody>
    </table>
  );
}

export default function WeeklyReportSummary({ payload, compact = false }) {
  const { projectName, managerName, period, form, stats } = payload;
  const highlights = savedWeeklyHighlights(payload);
  return (
    <article className={'wr-sheet' + (compact ? ' is-compact' : '')}>
      <header>
        <h2>주간업무보고</h2>
        <div className="wr-signatures">
          {['담당', '이사', '실장', '사장'].map((label, index) => (
            <div key={label}><span>{label}</span><b>{index === 0 ? managerName : ''}</b></div>
          ))}
        </div>
      </header>
      <div className="wr-byline"><strong>{projectName}</strong><span>{period?.display}</span></div>
      <div className="wr-sheet-top">
        <WeeklyProgress stats={Array.isArray(stats) ? stats : []} showCounts={!compact} />
        <div>
          <h3>주요보고</h3>
          <ol>{highlights.map((text, i) => <li key={i}>{text}</li>)}</ol>
        </div>
      </div>
      <table className="wr-sheet-items">
        <thead><tr><th>구분</th><th>금주 현황</th><th>차주 계획</th></tr></thead>
        <tbody>
          {WEEKLY_SECTIONS.map(section => (
            <tr key={section.currentKey}>
              <th scope="row">{section.title}{!compact && section.subtitle && <small>{section.subtitle}</small>}</th>
              {[section.currentKey, section.nextKey].map(key => (
                <td key={key}>
                  {Array.from({ length: section.count }, (_, i) => (
                    <div key={i}>{form?.[key]?.[i]}</div>
                  ))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
