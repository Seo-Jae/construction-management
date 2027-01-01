// Version 1. Keep the same ordering as site_guard.score_result for published cards.
export const autoItems=[
  ['최초위험성평가 등록',5],['수시평가 제출률',10],['기한 내 제출률',10],
  ['조치 완료율',10],['기한 내 완료율',10]
];
export const reviewItems=[
  ['부적합 조치 이행','조치 적정성·재발 방지','원인에 맞는 조치 결과','재점검과 예방 대책'],
  ['현장 자체 점검','점검 이행','계획한 점검일 준수','실시자와 점검일 기록'],
  ['현장 자체 점검','점검 범위','작업 구역별 확인','변경 공정 반영'],
  ['현장 자체 점검','점검 내용','위치와 작업 명시','위험 요인과 판단 근거'],
  ['현장 자체 점검','점검 후 관리','조치 또는 이상 없음 기록','현장 책임자 검토'],
  ['안전교육 및 소통','교육 실시','교육 일시와 주제','대상자 참석 내역'],
  ['안전교육 및 소통','위험 정보 공유','작업별 위험 안내','작업자 이해 확인'],
  ['안전교육 및 소통','의견 수렴','의견 청취 기록','검토 결과 현장 공유'],
  ['현장 정리 및 관리','통로 관리','통로 구분 상태','적치물 유무 점검'],
  ['현장 정리 및 관리','자재 보관','보관 구역 구분','정리 상태 확인'],
  ['현장 정리 및 관리','작업 구역 정리','잔재물 정리','작업 종료 후 확인']
];
export const zeroItem=['점검 적정성·재발 방지','이상 없음 근거 확인','재점검과 예방 대책'];
export const reviewForm=row=>({
  checks:row.form?.checks||Array(22).fill(null),reasons:row.form?.reasons||Array(11).fill(''),
  zeroConfirmed:!row.basis?.issues&&!!row.form?.zeroConfirmed,
  zeroNote:!row.basis?.issues?row.form?.zeroNote||'':''
});
export function previewScore(e,form){
  const yes=form.zeroConfirmed&&form.zeroNote.trim();
  const rate=(n,total)=>total?Math.round(100*n/total)/10:null;
  const auto=[e.initial?5:0,rate(e.sent,e.due),rate(e.onTime,e.due),
    !e.issues&&yes?10:rate(e.done,e.issues),!e.issues&&yes?10:rate(e.timely,e.issues)];
  const grades=reviewItems.map((_,i)=>{
    const [a,b]=form.checks.slice(2*i,2*i+2);
    return a==null||b==null?null:2.5*(Number(a)+Number(b));
  });
  const sum=v=>v.includes(null)?null:Math.round(10*v.reduce((a,b)=>a+b,0))/10;
  const autoScore=sum(auto),hqScore=sum(grades);
  return {auto,grades,reasons:form.reasons,basis:e,autoScore,hqScore,total:sum([autoScore,hqScore])};
}
export function autoReasons(e){
  const explain=(miss,total,unit)=>total?miss?miss+unit+' 미이행':'충족':'대상 없음';
  return [e.initial?'등록 완료':'최초평가 미등록',
    e.due?e.sent+' / '+e.due+'회'+(e.sent<e.due?' · 미제출 '+(e.due-e.sent)+'회':''):e.configured?'회차 미도래':'주기 미설정',
    e.due?e.onTime+' / '+e.due+'회'+(e.onTime<e.due?' · 지연·누락 '+(e.due-e.onTime)+'회':''):'산정 보류',
    e.issues?e.done+' / '+e.issues+'건 · '+explain(e.issues-e.done,e.issues,'건'):'기한 도래 0건',
    e.issues?e.timely+' / '+e.issues+'건'+(e.timely<e.issues?' · 기한 초과 '+(e.issues-e.timely)+'건':''):'기한 도래 0건'];
}
export function scoreBlock(row,form,score,dirty){
  if(!row.closed)return '평가월이 종료된 뒤 확정할 수 있습니다.';
  if(!row.basis.due)return '수시평가 주기와 기한 도래 회차를 확인해 주세요.';
  if(!row.basis.issues&&(!form.zeroConfirmed||!form.zeroNote.trim()))return '조치 대상 0건의 확인 근거를 남겨 주세요.';
  if(score.hqScore===null)return '본사 평가 기준을 모두 선택해 주세요.';
  if(score.grades.some((v,i)=>v<5&&!form.reasons[i].trim()))return '감점 사유를 모두 입력해 주세요.';
  if(dirty||!row.revision)return '확정 전에 평가 내용을 저장해 주세요.';
  return '';
}
export async function callScore(client,action,site,month,row,form){
  const {error,data}=await client.rpc('safety_month_score_v1',{p_action:action,p_site:site,p_month:month+'-01',
    p_input:row?{revision:row.revision,basis:row.basis,...(action==='draft'?{form}:{})}:{}});
  if(error||!data?.mode)throw Error(['P0001','42501','40001'].includes(error?.code)?error.message:'현장 평가표를 처리하지 못했습니다. 다시 조회해 주세요.');
  return data;
}
