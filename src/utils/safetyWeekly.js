import {offset,reportDate} from './weeklyDirector.js';

export async function callWeekly(client,action,week=null,input={}){
  const {data,error}=await client.rpc('safety_weekly_v1',{p_action:action,p_week:week,p_input:input});
  if(error)throw Error(['P0001','40001','42501'].includes(error.code)?error.message:'안전팀 주간업무를 처리하지 못했습니다. 다시 조회해 주세요.');
  if(!data)throw Error('주간업무 조회 결과를 확인해 주세요.');
  return data;
}
export function weekForm(data){
  if(!data.lead)return {safety:data.body||''};
  return {safety:data.edit?.safety||'',repair:data.edit?.repair||'',schedule:data.edit?.schedule||Array(7).fill('')};
}
export const repairDates=week=>Array.from('월화수목금토일',(day,i)=>offset(reportDate(week),i).slice(5).replace('-','/')+' ('+day+')');
export const stageLabel={none:'미작성',draft:'작성 중',pending:'결재 요청 중',approved:'승인 완료',rejected:'반려'};
export function mergeTeam(doc,team){
  if(!doc||!team?.managed)return doc;
  const final=team.final;
  return {...doc,office:{...doc.office,safety:final?.safety||'',repair:final?.repair||''},
    schedule:final?.schedule||Array(7).fill('')};
}
// Keep drafts and recipient data out of general weekly reports. The private
// weekly register remains authoritative for edits, archives, printing and Excel.
export function preserveOffice(doc,team,saved){
  if(!team?.managed)return doc;
  return mergeTeam(doc,{managed:true,final:{safety:saved?.office.safety,repair:saved?.office.repair,schedule:saved?.schedule}});
}
export const scoreCriteria=[
  ['위험성평가 제출',25,'최초평가 등록과 수시평가 회차별 제출 현황'],
  ['부적합 조치 이행',25,'기한 내 조치 완료와 반복 지적 사항 개선'],
  ['현장 자체 점검',20,'자체 점검 기록과 발견 사항의 구체성'],
  ['안전교육 및 소통',15,'교육 기록과 작업자 의견 반영 내역'],
  ['현장 정리 및 관리',15,'통로, 자재 보관 및 작업 구역 관리 상태'],
];
