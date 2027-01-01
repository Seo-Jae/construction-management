export const safetyTemplates = ['hq_safety_portal'];
export const safetyPages = ['Dashboard', '근로계약서 조회', '부적합조치결과'];
export function safetyAccess(role, access, profile) {
  const portal = safetyTemplates.includes(access?.permissionTemplateCode);
  const locked = profile?.safety_only === true || portal || role==='안전관리자';
  const construction=role==='담당자' && !locked && access?.departmentCode==='construction'
    && ['home_project','selected'].includes(access.accessScope);
  return {locked, allowed:(portal && role==='안전관리자') || role==='최고관리자' || construction};
}
const labels = {
  missing:'미작성', required:'미작성', form_ready:'양식 입력', pdf_generated:'서명 대기',
  scan_verified:'확인 대기', manager_confirmed:'계약 완료', excluded:'대상 제외',
  rejected:'반려', ambiguous:'동명이인 확인',
};
export const isDone = r => r.state === '조치 완료';
export function workerStatus(status) {return labels[status] || '확인 필요'}
export function checkContract(w) {return !['manager_confirmed','excluded'].includes(w.status)}
export function dayGap(at,today) {return Math.round((Date.parse(at)-Date.parse(today))/86400000)}
export function scoped(rows,site) {return site ? rows.filter(r=>r.site===site) : rows}
export function safetySummary(data,site,today) {
  const workers=scoped(data.workers,site);
  const present=workers.filter(w=>w.present);
  const required=present.filter(w=>w.status!=='excluded');
  const pending=required.filter(checkContract);
  const issues=scoped(data.issues,site).slice().sort((a,b)=>Number(isDone(a))-Number(isDone(b))||a.deadline.localeCompare(b.deadline));
  const open=issues.filter(r=>!isDone(r));
  const late=open.filter(r=>r.deadline<today);
  const reported=site?Number(data.reports.includes(site)):data.reports.length;
  return {workers,present,required,pending,issues,open,late,reported};
}
export function listGroups(s,contracts) {
  if(contracts)return {
    '출역 인원':s.present, '확인 필요':s.pending,
    '미작성':s.pending.filter(w=>workerStatus(w.status)==='미작성'),
    '진행·반려':s.pending.filter(w=>workerStatus(w.status)!=='미작성'),
    '월 등록부':s.workers.filter(w=>!['missing','ambiguous'].includes(w.status))
  };
  return {'전체':s.issues,'미완료':s.open,'기한 초과':s.late,'미조치':s.open.filter(r=>r.state==='미조치'),
    '조치 중':s.open.filter(r=>r.state==='조치 중'),'조치 완료':s.issues.filter(isDone)};
}
export function percentage(n,total) {
  return total?Math.round(n*1000/total)/10:null;
}
