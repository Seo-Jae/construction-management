export const safetyTemplates = ['hq_safety_portal'];
export const safetyPages = ['Dashboard', '위험성평가', '부적합조치결과', '주간업무보고', '현장 평가표'];
export const safetyOffice = role=>role==='안전관리자'||role==='최고관리자';
export function safetyAccess(role, access, profile) {
  const portal = safetyTemplates.includes(access?.permissionTemplateCode);
  const locked = profile?.safety_only === true || portal || role==='안전관리자';
  const construction=role==='담당자' && !locked && access?.departmentCode==='construction'
    && ['home_project','selected'].includes(access.accessScope);
  return {locked, allowed:(portal && role==='안전관리자') || role==='최고관리자' || construction};
}
export const isDone = r => r.state === '조치 완료';
export function dayGap(at,today) {return Math.round((Date.parse(at)-Date.parse(today))/86400000)}
export function scoped(rows,site) {return site ? rows.filter(r=>r.site===site) : rows}
export function safetySummary(data,site,today) {
  const assessments=data.sites.filter(name=>!site||name===site).map(name=>assessmentRow(data,name,today));
  const issues=scoped(data.issues,site).slice().sort((a,b)=>Number(isDone(a))-Number(isDone(b))||a.deadline.localeCompare(b.deadline));
  const open=issues.filter(r=>!isDone(r));
  const late=open.filter(r=>r.deadline<today);
  return {issues,open,late,assessments};
}
export function listGroups(s) {
  return {'전체':s.issues,'미완료':s.open,'기한 초과':s.late,'미조치':s.open.filter(r=>r.state==='미조치'),
    '조치 중':s.open.filter(r=>r.state==='조치 중'),'조치 완료':s.issues.filter(isDone)};
}
export function percentage(n,total) {
  return total?Math.round(n*1000/total)/10:null;
}
export const shiftDate=(day,n)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10);

// Each change begins on a new period. Number from the first cycle even after a cadence change.
export function assessmentRow(data,site,day) {
  const plans=scoped(data.plans||[],site).sort((a,b)=>a.start.localeCompare(b.start));
  const docs=scoped(data.assessments||[],site);
  const initial=docs.find(d=>d.kind==='initial');
  const byPeriod=new Map(docs.filter(d=>d.kind==='recurring').map(d=>[d.start,d]));
  const periods=[];
  for(const [index,plan] of plans.entries()){
    if(![7,14].includes(plan.days))continue;
    const next=plans[index+1]?.start;
    for(let start=plan.start;start<=day && (!next||start<next);start=shiftDate(start,plan.days)){
      periods.push({start,end:shiftDate(start,plan.days-1),days:plan.days,number:periods.length+1,doc:byPeriod.get(start)});
    }
  }
  periods.reverse();
  const current=periods[0];
  const missed=periods.slice(1).filter(row=>!row.doc);
  const latest=plans.at(-1);
  return {site,plans,latest,initial,current,periods,missed,locked:byPeriod.size>0||plans.length>1,
    status:!latest?'주기 미설정':!current?'시작 전':current.doc?'제출 완료':'미제출'};
}

export function assessmentGroups(rows){
  return {
    '전체':rows,
    '최초 미제출':rows.filter(r=>!r.initial),
    '이번 회차 미제출':rows.filter(r=>r.current&&!r.current.doc),
    '이전 회차 누락':rows.filter(r=>r.missed.length),
    '주기 미설정':rows.filter(r=>!r.latest),
  };
}

export const riskFileTypes='.pdf,.hwp,.hwpx,.docx,.xls,.xlsx,.jpg,.jpeg,.png';
export function checkRiskFile(file){
  if(!file?.size)return '빈 파일은 등록할 수 없습니다.';
  if(file.size>20971520)return '파일은 20MB 이하로 선택해 주세요.';
  if(file.name.length>200 || /[\\/:*?"<>|]/.test(file.name) || !riskFileTypes.split(',').some(ext=>file.name.toLowerCase().endsWith(ext)))
    return '파일명과 파일 형식을 확인해 주세요.';
  return '';
}
