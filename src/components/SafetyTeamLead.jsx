import {useState,useEffect} from 'react';
import {supabase} from '../supabaseClient';
import {callWeekly} from '../utils/safetyWeekly.js';
import {confirmAction} from '../utils/erpFeedback.js';

export default function SafetyTeamLead({member,disabled,notify}){
  const [state,set]=useState(null);
  const [busy,lock]=useState(false);
  const [error,fail]=useState('');
  const [reload,tick]=useState(0);
  useEffect(()=>{
    let alive=true;
    callWeekly(supabase,'team').then(r=>{if(alive)set(r)}).catch(e=>{if(alive)fail(e.message)});
    return ()=>{alive=false};
  },[reload]);
  const id=member.auth_user_id;
  const current=id===state?.leader;
  const change=async()=>{
    const name=member.manager_name||member.email;
    const msg=current?'안전팀장 지정을 해제할까요? 다음 팀장이 지정될 때까지 결재와 보고서 작성이 중지됩니다.':
      name+' 님을 안전팀장으로 지정할까요? '+(state.leader?'기존 팀장의 권한과 대기 중인 결재는 새 팀장에게 넘어갑니다.':'하자 작성과 주간업무 확정 권한이 부여됩니다.');
    lock(true);
    try{
      if(!await confirmAction(msg))return;
      set(await callWeekly(supabase,'assign',null,{leader:current?null:id,revision:state.revision}));
      notify(current?'안전팀장 지정을 해제했습니다.':'안전팀장을 지정했습니다.');
    }catch(e){fail(e.message);set(null)}
    finally{lock(false)}
  };
  return <section className="um-callout">
    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}>
      <strong>안전팀장 · {state?(state.name||'미지정'):'조회 중'}</strong>
      {error?<button className="um-push" onClick={()=>{fail('');tick(x=>x+1)}}>다시 조회</button>:
        <button type="button" className="um-push" disabled={!state||disabled||busy} onClick={change}>
          {current?'팀장 지정 해제':state?.leader?'이 회원으로 팀장 변경':'안전팀장 지정'}</button>}
    </div>
    <p>{error||'팀장 한 명에게 안전 보고 결재, 하자 작성과 총괄 확정 권한을 부여합니다. 확인 시 즉시 적용됩니다.'}</p>
  </section>;
}
