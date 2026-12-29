const fields = [
  ['contractAmount', '금회 계약 기성'], ['outsideAmount', '계약 외 경비'],
  ['directLaborAmount', '계약 외 노무비'], ['settlementDeduction', '명세서 공제'],
  ['settlementDeductionInClaim', '기성에 포함된 공제'], ['paymentAmount', '노임분할표 지급합계'],
];

export default function LaborApprovalSummary({summary}) {
  if (!summary) return <p>노임 집계 정보를 불러올 수 없습니다.</p>;
  return <dl style={{display:'grid', gridTemplateColumns:'1fr auto', margin:0,
    fontSize:13, gap:'8px 16px', padding:14, background:'#f3f7fb', color:'#183952',
    border:'1px solid #d4e0ee', fontVariantNumeric:'tabular-nums'}}>
    {fields.map(([key, name]) => {
      const amount = Number(summary[key]);
      return <div key={key} style={{display:'contents', fontWeight:key === 'paymentAmount' ? 700 : 400}}>
        <dt>{name}</dt><dd style={{textAlign:'right', margin:0}}>
          {summary[key] != null && Number.isFinite(amount) ? amount.toLocaleString('ko-KR')+'원' : '–'}
        </dd>
      </div>;
    })}
  </dl>;
}
