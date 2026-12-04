import { FONTS } from '../utils/laborSheetFormatting';
export default function LaborSheetFormatting({meta,disabled,onFormat,onNote}) {
  return <div className="sheet-formatting">
    <select aria-label="글꼴" disabled={disabled} value={meta.font||'기본 글꼴'} onChange={e=>onFormat({font:e.target.value})}>{FONTS.map(font=><option key={font}>{font}</option>)}</select>
    <select aria-label="글씨 크기" disabled={disabled} value={meta.fontSize||12} onChange={e=>onFormat({fontSize:Number(e.target.value)})}>{[10,11,12,14,16,18,20,24].map(size=><option key={size}>{size}</option>)}</select>
    {[['bold','굵게','B'],['italic','기울임','I'],['underline','밑줄','U']].map(([key,label,text])=><button key={key} aria-label={label} aria-pressed={!!meta[key]} className={meta[key]?'chosen':''} disabled={disabled} onClick={()=>onFormat({[key]:!meta[key]})}>{text}</button>)}
    <label>글자색 <input type="color" aria-label="글자색" disabled={disabled} value={meta.color||'#172033'} onChange={e=>onFormat({color:e.target.value})}/></label>
    <label>채우기 <input type="color" aria-label="채우기 색" disabled={disabled} value={meta.fill||'#ffffff'} onChange={e=>onFormat({fill:e.target.value})}/></label>
    <select aria-label="정렬" disabled={disabled} value={meta.align||''} onChange={e=>onFormat({align:e.target.value})}><option value="">자동 정렬</option><option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option></select>
    <select aria-label="숫자 표시" disabled={disabled} value={meta.numberFormat||''} onChange={e=>onFormat({numberFormat:e.target.value})}><option value="">일반 숫자</option><option value="integer">정수 표시</option><option value="decimal">소수 2자리</option><option value="percent">백분율</option></select>
    <button onClick={onNote}>셀 메모 {meta.note?'●':''}</button>
    <details className="sheet-formula-help"><summary>수식 도움말</summary><div>=J1*K1 / =SUM(J1:J10) / =ROUND(J1*1.1,2)<br/>사칙연산, %, ^, 셀·범위 참조, SUM, AVERAGE, MIN, MAX, COUNT, ROUND, ABS, IF(조건,값,값)<br/>절대참조: $J$1 · 행 번호는 팝업 기준입니다.<br/>계약·실행 금액 열은 기존 기준으로 자동 계산합니다.</div></details>
  </div>;
}
