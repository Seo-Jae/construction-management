import {useEffect,useState,useContext} from 'react';
import {ChevronLeft,ChevronRight,Refresh,Done,SendOutlined,SaveOutlined,FactCheckOutlined,CalendarMonthOutlined} from '@mui/icons-material';
import {supabase} from '../supabaseClient';
import {DraftNavigation,useDraftGuard,useDraftState} from '../hooks/useDraftNavigation.jsx';
import {confirmAction} from '../utils/erpFeedback.js';
import {sunday,offset,reportDate} from '../utils/weeklyDirector.js';
import {callWeekly,stageLabel,weekForm,repairDates,scoreCriteria} from '../utils/safetyWeekly.js';
import './SafetyWeekly.css';

const actions={draft:'안전 업무를 임시저장했습니다.',submit:'팀장에게 결재를 요청했습니다.',approve:'승인했습니다. 안전과 하자를 함께 확정하면 총괄에 반영됩니다.',
  reject:'반려 사유를 담당자에게 전달했습니다.',compose:'팀장 작성본을 임시저장했습니다.',publish:'안전과 하자를 주간업무총괄에 함께 반영했습니다.'};
const check={submit:'안전 업무를 팀장에게 결재 요청할까요?',approve:'담당자의 안전 보고를 승인할까요? 승인 후 팀장 작성본에서 내용을 보완할 수 있습니다.',
  reject:'작성한 사유로 안전 보고를 반려할까요?',publish:'안전과 하자 내용을 함께 확정할까요? 해당 주차의 주간업무총괄과 엑셀에 반영됩니다.'};

export default function SafetyWeekly({today,notify,preview}){
  const current=sunday(today);
  const [week,choose]=useState(current);
  const [reload,tick]=useState(0);
  const [data,set]=useState(null);
  const [error,fail]=useState('');
  const go=useContext(DraftNavigation).navigate;
  const load=next=>go(()=>{set(null);fail('');choose(next);tick(n=>n+1)});
  useEffect(()=>{
    const changed=()=>{set(null);fail('');tick(n=>n+1);notify('안전팀장이 변경되어 작성 권한을 다시 확인했습니다.','info')};
    window.addEventListener('safety-week-access',changed);
    return ()=>window.removeEventListener('safety-week-access',changed);
  },[notify]);
  useEffect(()=>{
    let active=true;
    callWeekly(supabase,preview?'overview':'read',week).then(row=>{if(active)set(row)})
      .catch(e=>{if(active)fail(e.message)});
    return ()=>{active=false};
  },[preview,reload,week]);
  return <div className="sf-workspace sw">
    <div className="sf-between sf-title">
      <h1>주간업무보고 <small>본사 안전팀</small></h1>
      <div className="sf-actions">
        <button className="sf-control" aria-label="전주" onClick={()=>load(offset(week,-7))}><ChevronLeft/></button>
        <b>{week} ~ {offset(week,6).slice(5)}</b>
        <button className="sf-control" disabled={week>=current} aria-label="차주" onClick={()=>load(offset(week,7))}><ChevronRight/></button>
        <button className="sf-control" onClick={()=>load(current)}>이번 주</button>
        <button className="sf-control" aria-label="주간업무 새로고침" onClick={()=>load(week)}><Refresh/></button>
      </div>
    </div>
    {error?<div className="sf-note" role="alert">{error}</div>:!data?<div className="sf-empty">주간업무를 불러오는 중입니다.</div>:
      preview?<Published data={data} week={week}/>:<Editor key={week+':'+reload} {...{data,week,notify,load}}/>}
  </div>;
}

function RepairWeek({week,values,onChange}){
  return <div className="sw-week-scroll">
    <div className="sw-week" role="group" aria-label="하자보수 주간 일정">
      {repairDates(week).map((label,i)=><label className="sw-day" key={label}>
        <b>{label}</b>
        {onChange?<textarea rows={3} aria-label={label+' 하자보수'} maxLength={500}
          value={values[i]} onChange={e=>onChange(values.map((v,j)=>i===j?e.target.value:v))}/>:
          <span>{values[i]}</span>}
      </label>)}
    </div>
  </div>;
}

function Published({data,week}){
  const doc=data.final;
  return <section className="sf-box sw-summary">
    <header><h2><FactCheckOutlined/>팀장 확정본</h2><small>최고관리자 · 읽기 전용</small></header>
    {doc?<div className="sw-fields"><b>안전</b><p>{doc.safety}</p>
      <b>하자보수</b><RepairWeek week={week} values={doc.schedule}/>
      <b>하자보수 특이사항</b><p>{doc.repair||'—'}</p></div>:
      <div className="sf-empty">{data.managed?'이번 주 안전·하자 확정본이 없습니다.':'최초 팀장 지정 주차부터 안전팀에서 작성합니다.'}</div>}
  </section>;
}

function Editor({data,week,notify,load}){
  const [row,set]=useState(data);
  const [form,edit,reset,dirty]=useDraftState(()=>weekForm(data));
  const [busy,lock]=useState(false);
  const [reason,explain]=useState('');
  const lead=row.lead;
  const pending=row.stage==='pending';
  const finalized=!!row.publishedAt;
  const enabled=row.assigned&&week>=row.activeFrom;
  const canWrite=enabled&&(lead||(!finalized&&!pending&&row.stage!=='approved'&&(row.stage==='none'||row.own||row.canTake)));
  const draft=lead?'compose':'draft';
  const status=finalized?'총괄 반영 완료':lead&&row.stage==='none'&&row.edit?'팀장 작성 중':stageLabel[row.stage];
  const setField=(key,value)=>edit({...form,[key]:value});
  const action=async op=>{
    if(busy)return false;
    if(op==='reject'&&!reason.trim()){notify('반려 사유를 입력해 주세요.','warning');return false}
    if((op==='draft'||op==='submit'||op==='publish')&&!form.safety.trim()){notify('안전 업무 내용을 작성해 주세요.','warning');return false}
    if(op==='publish'&&!form.repair.trim()&&!form.schedule.some(v=>v.trim())){
      notify('하자보수 일정 또는 특이사항을 작성해 주세요. 하자가 없다면 ‘특이사항 없음’을 선택하세요.','warning');return false;
    }
    lock(true);
    try{
      if(check[op]&&!await confirmAction(check[op]))return false;
      const next=await callWeekly(supabase,op,week,{revision:row.revision,teamRevision:row.teamRevision,editRevision:row.editRevision,
        ...(['approve','reject'].includes(op)?{reason}:form)});
      set(next);reset(weekForm(next));explain('');
      window.dispatchEvent(new Event('safety-week-changed'));
      notify(actions[op],'success');
      return true;
    }catch(e){notify(e.message,'error');return false}
    finally{lock(false)}
  };
  useDraftGuard({title:'안전팀 주간업무보고',detail:week,dirty,busy,save:()=>action(draft)});
  const decision=lead&&pending;
  const unsynced=lead&&finalized&&(dirty||form.safety!==row.final.safety||form.repair!==row.final.repair||
    JSON.stringify(form.schedule)!==JSON.stringify(row.final.schedule));
  return <>
    <section className="sf-box sw-status">
      <div><small>보고일</small><b>{reportDate(week)}</b></div>
      <div><small>작성 권한</small><b>{lead?'팀장 · 안전 및 하자':'담당자 · 안전'}</b></div>
      <div><small>결재자</small><b>{row.leaderName||'팀장 미지정'}</b></div>
      <div><small>보고 상태</small><b className={row.stage==='rejected'?'sf-red':''}>{unsynced?'수정본 미반영':status}</b></div>
    </section>
    {!enabled&&<div className="sf-note">{row.assigned?'팀장 지정 전의 보고는 기존 총괄에서 확인해 주세요.':'최고관리자가 회원관리에서 안전팀장을 지정한 뒤 작성할 수 있습니다.'}</div>}
    {lead&&row.pending.length>0&&<div className="sw-requests"><b>결재 대기 {row.pending.length}건</b>
      {row.pending.map(day=><button key={day} className="sf-control" aria-pressed={week===day} onClick={()=>load(day)}>보고일 {reportDate(day)}</button>)}</div>}
    <div className={lead?'sw-body sw-lead':'sw-body'} inert={busy||undefined}>
      <section className="sf-box">
        <header><h2><FactCheckOutlined/>{lead?'안전 · 팀장 작성본':'안전 업무'}</h2><small>{dirty?'저장 전':unsynced?'수정본 임시저장':status}</small></header>
        <div className="sw-fields sw-safety">
          {row.reason&&<div className="sf-note"><b>반려 사유</b><p>{row.reason}</p></div>}
          {lead&&row.body&&<div className="sw-review">
            <div className="sf-between"><b>{row.authorName} · 담당자 보고</b>
              {row.stage==='approved'&&<button className="sf-control" onClick={async()=>{
                if(!form.safety||await confirmAction('팀장 작성본의 안전 내용을 승인한 원문으로 바꿀까요?'))setField('safety',row.body);
              }}>승인 원문 적용</button>}</div>
            <p>{row.body}</p>
            {decision&&(row.own?<small>본인이 요청한 보고는 직접 승인할 수 없습니다.</small>:<>
              <textarea aria-label="반려 사유" rows={2} placeholder="반려할 경우 사유를 입력하세요." maxLength={1000} value={reason} onChange={e=>explain(e.target.value)}/>
              <div className="sf-actions">{dirty&&<small>임시저장 후 결재해 주세요.</small>}
                <button className="sf-control" disabled={dirty} onClick={()=>action('reject')}>반려</button>
                <button className="sf-control primary" disabled={dirty} onClick={()=>action('approve')}>승인</button></div>
            </>)}
          </div>}
          <label className="sw-main">안전 업무 내용
            <textarea aria-label="안전 업무 내용" placeholder="주요 점검 결과와 후속 계획을 입력하세요." rows={7}
              maxLength={5000} value={form.safety} readOnly={!canWrite} onChange={e=>setField('safety',e.target.value)}/>
          </label>
          <small>{form.safety.length.toLocaleString()} / 5,000자</small>
        </div>
      </section>
      {lead?<section className="sf-box sw-repairs">
        <header><h2><CalendarMonthOutlined/>하자보수 <small>팀장 전용</small></h2>
          <div className="sf-actions"><small>날짜 아래에 현장명과 작업 일정을 입력하세요.</small>
            <button className="sf-control" disabled={!canWrite||!!form.repair.trim()||form.schedule.some(v=>v.trim())}
              onClick={()=>setField('repair','특이사항 없음')}>특이사항 없음</button>
          </div>
        </header>
        <div className="sw-fields">
          <RepairWeek week={week} values={form.schedule} onChange={canWrite?values=>setField('schedule',values):null}/>
          <label>하자보수 특이사항<textarea rows={2} aria-label="하자보수 특이사항" maxLength={2500}
            value={form.repair} readOnly={!canWrite} onChange={e=>setField('repair',e.target.value)}/></label>
        </div>
      </section>:<section className="sf-box">
        <header><h2>결재 진행</h2></header>
        <div className="sw-steps">{['안전 업무 작성','팀장 결재','총괄 반영'].map((v,i)=>{
          const at=finalized?3:row.stage==='approved'?2:pending?1:0;
          return <div key={v} data-at={at===i}><b>{i<at?<Done/>:i+1}</b>{v}</div>;
        })}<p>팀장이 반려한 보고는 사유를 확인하고 수정한 뒤 다시 요청할 수 있습니다.</p></div>
      </section>}
    </div>
    <footer className="sf-between sf-box sw-foot">
      <span>{lead?'안전과 하자를 함께 확정하면 주간업무총괄에 반영됩니다.':pending?'결재를 요청했습니다. 팀장의 검토를 기다려 주세요.':'승인 후 팀장이 최종 확정합니다.'}</span>
      <div className="sf-actions">
        <button className="sf-control" disabled={busy||!dirty||!canWrite} onClick={()=>action(draft)}><SaveOutlined/>임시저장</button>
        {lead?<button className="sf-control primary" disabled={busy||!enabled||pending||(finalized&&!unsynced)}
          onClick={()=>action('publish')}><Done/>{finalized?'수정본 재확정':'안전·하자 함께 확정'}</button>:
          <button className="sf-control primary" disabled={busy||!canWrite} onClick={()=>action('submit')}>
            <SendOutlined/>{row.reason?'재결재 요청':'팀장 결재 요청'}</button>}
      </div>
    </footer>
  </>;
}

export function ScorePreview({site}){
  const empty=()=>scoreCriteria.map(()=>'');
  const [values,set]=useState(empty);
  const done=values.filter(x=>x!=='').length;
  const sum=values.reduce((s,x)=>s+Number(x),0);
  return <div className="sf-workspace sw">
    <div className="sf-between sf-title"><h1>현장 평가표 <small>배점 시안</small></h1>
      <button className="sf-control" onClick={()=>set(empty())}><Refresh/>점수 초기화</button>
    </div>
    <section className="sf-box sw-score">
      <header><h2>{site||'현장 공통 평가 기준'}</h2><small>시안의 점수는 저장하거나 현장 실적에 반영하지 않습니다.</small></header>
      <div className="sw-grid"><b>평가 항목</b><b>확인 기준</b><b>배점</b><b>예시 점수</b></div>
      {scoreCriteria.map(([name,max,basis],i)=><div className="sw-grid" key={name}>
        <strong>{name}</strong><span>{basis}</span><b>{max}점</b>
        <input aria-label={name+' 예시 점수'} type="number" min={0} max={max} value={values[i]}
          onChange={e=>{const v=e.target.value;if(!v||(/^\d+$/.test(v)&&Number(v)<=max))set(values.map((x,j)=>i===j?v:x))}}/>
      </div>)}
      <div className="sf-between sw-total"><b>입력 {done} / {values.length}개 항목</b><strong>{done===values.length?sum+'점':'평가 중'} / 100점</strong></div>
    </section>
  </div>;
}
