import DashboardToast from './DashboardToast.jsx';
import {useCallback,useEffect,useState} from 'react';
import {supabase} from '../supabaseClient';
import {matchesRegistration} from '../utils/signupRequest.js';
import './Signup.css';

export function SignupDecision({item,projects,onReviewed}) {
  const safety=item.area==='safety';
  const isNew=!safety&&Boolean(item.site);
  const [selected,setSelected]=useState([]);
  const assigned=projects.filter(name=>selected.includes(name));
  const match=isNew?projects.find(p=>matchesRegistration(p,item.project)):'';
  const [create,setCreate]=useState(isNew&&!match);
  const [project,choose]=useState(match||(!isNew&&item.organization==='현장'?item.project:''));
  const [pending,confirm]=useState('');
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const target=safety?assigned.join(', '):create?item.project:project;
  const process=async()=>{
    if(busy)return;
    wait(true);fail('');
    try{
      const {data,error}=safety&&pending==='assign'
        ?await supabase.rpc('approve_safety_signup',{p_applicant:item.id,p_projects:assigned})
        :await supabase.rpc('review_signup',{p_applicant:item.id,p_action:pending,p_project:pending==='assign'?project:null});
      if(error)throw error;
      window.dispatchEvent(new Event('user-account-changed'));
      if(pending==='create')window.dispatchEvent(new CustomEvent('project-registry-changed',{detail:{projectName:data}}));
      await onReviewed(pending==='reject'?'가입 신청을 거절했습니다.':safety?'안전관리자 가입을 승인하고 '+data+'개 현장을 배정했습니다.':data+' · 회원 승인을 완료했습니다.');
    }catch(e){fail(e.message);confirm('');}
    finally{wait(false);}
  };
  return <div className="wj wj-review">
    <h3>{isNew?'신규 현장 개설 신청':item.area==='safety'?'안전관리 회원가입 신청':'회원가입 신청'}</h3>
    <dl><dt>신청자</dt><dd>{item.name} · {item.position}</dd>
      <dt>이메일</dt><dd>{item.email}</dd>{safety?<><dt>역할</dt><dd>안전관리자</dd></>:<><dt>근무처</dt><dd>{item.project}</dd></>}
      {isNew&&<><dt>시작일</dt><dd>{item.start||'미정'}</dd><dt>종료일</dt><dd>{item.end||'미정'}</dd></>}
    </dl>
    {match&&<p className="wj-warning">같은 이름의 현장이 등록되어 있습니다. 기존 현장을 확인해 주세요.</p>}
    {isNew&&!match&&<div className="wj-modes">
      <button disabled={!!pending} aria-pressed={create} onClick={()=>setCreate(true)}>신규 개설</button>
      <button disabled={!!pending} aria-pressed={!create} onClick={()=>setCreate(false)}>기존 현장 연결</button>
    </div>}
    {safety&&<fieldset className="wj-assign" disabled={!!pending||busy}>
      <legend>담당 현장 · {assigned.length}개 선택</legend>
      <div>{projects.map(name=><label key={name}><input type="checkbox" checked={assigned.includes(name)}
        onChange={e=>setSelected(e.target.checked?[...assigned,name]:assigned.filter(p=>p!==name))}/>{name}</label>)}
        {!projects.length&&<p>배정 가능한 현장이 없습니다.</p>}</div>
    </fieldset>}
    {!safety&&!create&&(isNew||item.organization==='본사')&&<label>접근 현장<select value={project} disabled={!!pending} onChange={e=>choose(e.target.value)}>
      <option value="">현장 선택</option>{projects.map(p=><option key={p}>{p}</option>)}
    </select></label>}
    {safety?<p>여러 현장을 선택할 수 있습니다. 선택한 현장에만 근로계약서 조회와 부적합 조치를 허용합니다.</p>:<p>담당자 · 공사 부서 · 선택한 한 현장에만 기본 권한을 부여합니다.
      {create&&' 승인 후 신청자가 공사기간과 골구도를 설정합니다.'}
      {!create&&isNew&&' 기존 현장의 공사기간과 골구도는 유지됩니다.'}</p>}
    {error&&<p role="alert">{error}</p>}
    {pending?<><div className="wj-warning" role="status">{item.name}님의 {pending==='reject'?'가입을 거절하시겠습니까?':pending==='create'?target+' 현장을 개설하고 가입을 승인하시겠습니까?':target+' 배정을 승인하시겠습니까?'}</div>
      <div className="wj-actions"><button disabled={busy} onClick={()=>confirm('')}>취소</button><button disabled={busy||(pending!=='reject'&&!target)} className="wj-primary" onClick={process}>{busy?'처리 중…':pending==='reject'?'거절 확정':'승인 확정'}</button></div></>:
      <div className="wj-actions"><button onClick={()=>confirm('reject')}>승인 거절</button>
      <button disabled={!target} className="wj-primary" onClick={()=>confirm(create?'create':'assign')}>{create?'현장 개설 및 승인':'현장 배정 및 승인'}</button></div>}
  </div>;
}

export function SignupDelegation({id,enabled,onChanged,disabled}) {
  const [busy,wait]=useState(false);
  const [error,fail]=useState('');
  const change=async()=>{
    wait(true);fail('');
    try{
      const {error}=await supabase.rpc('set_signup_reviewer',{p_reviewer:id,p_enabled:!enabled});
      if(error)throw error;
      onChanged(id,!enabled);
    }catch(e){fail(e.message);}
    finally{wait(false);}
  };
  return <div className="wj wj-review">
    <div className="wj-line"><b>회원가입 및 현장 개설 승인</b>
      <button className={enabled?'':'wj-primary'} disabled={disabled||busy} onClick={change}>{busy?'처리 중…':enabled?'위임 회수':'승인 권한 위임'}</button>
    </div>
    <p>{disabled?'회원 변경을 먼저 저장해 주세요.':'누르면 즉시 적용됩니다. 신규 담당자 승인·거절과 현장 개설만 허용됩니다.'}</p>
    {error&&<p role="alert">{error}</p>}
  </div>;
}

export function SignupInbox({projects}){
  const [rows,setRows]=useState([]);
  const [id,select]=useState('');
  const [busy,wait]=useState(true);
  const [error,fail]=useState('');
  const [notice,setNotice]=useState('');
  const current=rows.find(r=>r.id===id)||rows[0];
  const load=useCallback(async(message='')=>{
    wait(true);fail('');setNotice(message);
    try{
      const {data,error}=await supabase.rpc('signup_review_list');
      if(error)throw error;
      setRows(data.pending);
    }catch(e){fail(e.message);setRows([]);}
    finally{wait(false);}
  },[]);
  useEffect(()=>{
    const timer=window.setTimeout(()=>void load(),0);
    return ()=>window.clearTimeout(timer);
  },[load]);
  return <div className="wj wj-inbox">
    {error&&<div className="wj-msg" role="alert">{error}</div>}
    {notice&&<DashboardToast message={notice} severity="success" onClose={() => setNotice('')} />}
    <div><header className="wj-line">가입 승인 대기 {rows.length}명<button disabled={busy} onClick={()=>load()}>새로고침</button></header>
    {rows.map(r=><button key={r.id} className="wj-person" aria-pressed={current.id===r.id} onClick={()=>select(r.id)}>
      {r.name} · {r.position}<small>{r.area==='safety'?'안전관리자 · 현장 배정 대기':(r.site?'신규 개설 · ':'')+r.project}</small></button>)}
    </div>
    <div>{busy?<p className="wj-msg">신청을 불러오는 중입니다.</p>:current?<SignupDecision key={current.id} item={current} projects={projects} onReviewed={load}/>:<p className="wj-msg">승인 대기 중인 신청이 없습니다.</p>}</div>
  </div>;
}
