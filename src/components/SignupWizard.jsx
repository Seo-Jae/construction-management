import {useEffect,useState} from 'react';
import {Autocomplete,Dialog,TextField} from '@mui/material';
import {registration} from '../supabaseClient';
import {codeDigits,RESEND_SECONDS,signupError} from '../utils/signupEmail.js';
import {signupMetadata, projectKey, matchesRegistration} from '../utils/signupRequest.js';
import NewProjectFields from './NewProjectFields.jsx';
import './Signup.css';

const initial={area:'construction',managerName:'',positionTitle:'',email:'',password:'',passwordConfirm:'',kind:'existing',
  projectName:'',contractor:'',site:'',later:true,start:'',end:''};
const modes=[['existing','기존 현장'],['new','신규 현장'],['hq','본사']];
const steps=['기본 정보','업무 선택','신청 확인'];

function CodeEntry({pending, busy, token, change, resend}) {
  const [now,setNow]=useState(Date.now);
  const remaining=Math.max(0,Math.ceil((pending.resendAt-now)/1000));
  useEffect(()=>{
    if(!remaining)return;
    const timer=setTimeout(()=>setNow(Date.now()),1000);
    return ()=>clearTimeout(timer);
  },[remaining,now]);
  return <>
    <div className="wj-address" role="status"><strong>{pending.email}</strong>
      <p>{pending.resendAt?'메일로 보낸 인증번호 6자리를 입력해 주세요.':'이메일 인증이 필요합니다. 받은 번호를 입력하거나 다시 요청해 주세요.'}</p>
    </div>
    <label className="wj-code">인증번호
      <input autoFocus type="text" inputMode="numeric" autoComplete="one-time-code"
        pattern="[0-9]{6}" placeholder="000000" required disabled={busy} value={token}
        onChange={e=>change(codeDigits(e.target.value))}/>
    </label>
    <div className="wj-line"><p>메일이 없으면 스팸함도 확인해 주세요.</p>
      <button type="button" disabled={busy||remaining>0} onClick={resend}>
        번호 재발송{remaining>0?' ('+remaining+'초)':''}
      </button>
    </div>
    <p>인증 후 관리자 승인이 완료되면 로그인할 수 있습니다.</p>
  </>;
}

export default function SignupWizard({projects,loading,projectError,onBack,onSuccess,pending,setPending}) {
  const [form,set]=useState(initial);
  const [step,go]=useState(pending?3:0);
  const [token,setToken]=useState('');
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const edit=(key,value)=>{set(prev=>({...prev,[key]:value}));fail('');};
  const field=(key,label,type='text',maxLength=80,autoComplete='off')=>
    <label>{label}<input type={type} autoFocus={key==='managerName'} required={type!=='date'} value={form[key]}
      autoComplete={autoComplete} maxLength={maxLength} onChange={e=>edit(key,e.target.value)}/></label>;
  const requested=form.contractor.trim()+' '+form.site.trim();
  const duplicate=projects.find(p=>matchesRegistration(p,requested));
  const awaitCode=email=>{
    setPending({email,resendAt:Date.now()+RESEND_SECONDS*1000});
    set(initial);
    setToken('');
    go(3);
  };
  const resend=async()=>{
    if(busy||Date.now()<pending.resendAt)return;
    wait(true);
    fail('');
    try{
      await registration.resend(pending.email);
      awaitCode(pending.email);
    }catch(e){
      if(e.status===429)setPending({...pending,resendAt:Date.now()+RESEND_SECONDS*1000});
      fail(signupError(e));
    }finally{wait(false);}
  };
  const submit=async event=>{
    event.preventDefault();
    if(busy)return;
    fail('');
    try{
      if(step===3){
        if(token.length!==6)return;
        wait(true);
        await registration.confirm(pending.email,token);
        onSuccess(pending.email,'verified');
        return;
      }
      if(!step){
        signupMetadata({...form,kind:'hq'});
        go(1);
        return;
      }
      const data=signupMetadata(form);
      if(form.kind==='new'&&duplicate)throw Error('이미 등록된 현장입니다. 기존 현장을 선택해 주세요.');
      if(step===1){go(2);return;}
      wait(true);
      const email=form.email.trim().toLowerCase();
      const result=await registration.submit({email,password:form.password,options:{emailRedirectTo:window.location.origin,data}});
      if(result==='verify')awaitCode(email);
      else onSuccess(email,result);
    }catch(e){
      fail(step<2?e.message:signupError(e,step===3));
    }finally{wait(false);}
  };
  const details=step===2?signupMetadata(form):null;
  return <Dialog open maxWidth={false} aria-labelledby="signup-title"
    onClose={()=>{if(!busy)onBack();}}
    slotProps={{paper:{sx:{m:1.5,width:740,maxWidth:'calc(100vw - 24px)',maxHeight:'calc(100dvh - 24px)',borderRadius:'6px'}}}}>
    <form className="wj wj-signup" onSubmit={submit}>
    <header><img src="/images/wooklim-logo.png" alt="" onError={e=>{e.target.hidden=true;}}/>욱림건설 ERP <span id="signup-title">회원가입</span>
      <button type="button" className="wj-close" disabled={busy} aria-label="회원가입 닫기" onClick={onBack}>×</button>
    </header>
    <div className="wj-layout">
      <aside><h2>회원가입</h2>{(pending?[...steps,'이메일 인증']:steps).map((t,i)=><div key={t} aria-current={step===i?'step':undefined}><b>{i<step?'✓':i+1}</b>{t}</div>)}
        <svg viewBox="0 0 160 110" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="M0 103h160M6 103V59l18-6 13 4v46M24 53v50M38 103V18L68 8l25 9v86M68 8v95M87 103V49l25-8 21 8v54M112 41v62M134 65l13-4 11 4v38M147 61v42"/>
          {[0,1,2,3,4,5,6,7].map(i=><path key={i} transform={'translate(0 '+i*10+')'} d="M45 23l16-5M75 20l11 4"/>)}
        </svg>
      </aside>
      <main><div className="wj-line"><h2>{['기본 정보 입력','담당 업무 선택','신청 내용 확인','이메일 인증'][step]}</h2>{step>0&&step<3&&<span>{form.managerName} · {form.positionTitle}</span>}</div>
      {step===3&&<CodeEntry key={pending.resendAt} pending={pending} busy={busy} token={token}
        change={value=>{setToken(value);fail('');}} resend={resend}/>}
      {!step&&<>
        <div className="wj-pair">{field('managerName','이름','text',40,'name')}{field('positionTitle','직책','text',40)}</div>
        {field('email','이메일 아이디','email',254,'email')}
        {field('password','비밀번호 (8자 이상)','password',128,'new-password')}
        {field('passwordConfirm','비밀번호 확인','password',128,'new-password')}
      </>}
      {step===1&&<>
        <b>업무 구분</b>
        <div className="wj-modes" role="group" aria-label="업무 구분">{[['construction','공사관리'],['safety','안전관리']].map(([key,name])=>
          <button key={key} type="button" aria-pressed={key===form.area} onClick={()=>{
            edit('area',key);
            if(key==='safety'&&form.kind==='new')edit('kind','existing');
          }}>{name}</button>)}</div>
        {form.area==='safety'?<div className="wj-address">
          <strong>안전관리자</strong>
          <p>가입 승인 시 관리자가 담당 현장을 배정합니다. 배정된 현장의 근로계약서 현황과 부적합 조치 결과를 한 화면에서 확인할 수 있습니다.</p>
        </div>:<>
        <b>근무처</b>
        <div className="wj-modes" role="group" aria-label="근무처">{modes.map(([key,name])=><button key={key} type="button" aria-pressed={key===form.kind} onClick={()=>edit('kind',key)}>{name}</button>)}</div>
        {form.kind==='existing'&&<>
          <Autocomplete size="small" options={projects} value={form.projectName||null} loading={loading}
            onChange={(_,p)=>edit('projectName',p||'')} filterOptions={(opts,s)=>opts.filter(t=>projectKey(t).includes(projectKey(s.inputValue)))}
            noOptionsText="일치하는 현장이 없습니다." loadingText="현장 조회 중" renderInput={params=><TextField {...params} label="근무 현장 검색" placeholder="건설사 또는 현장명"/>}/>
          {projectError&&<p role="alert">{projectError}</p>}
          <p>목록에 없는 현장은 신규 현장에서 개설을 신청하세요.</p>
        </>}
        {form.kind==='new'&&<>
          <NewProjectFields form={form} edit={edit}>
            {duplicate&&<button type="button" onClick={()=>{edit('projectName',duplicate);edit('kind','existing');}}>등록된 {duplicate} 선택</button>}
          </NewProjectFields>
          <p>확정된 날짜만 입력해도 됩니다. 승인 후 담당자가 Dashboard에서 공사기간과 골구도를 설정할 수 있습니다.</p>
        </>}
        {form.kind==='hq'&&<p>근무처는 본사로 지정됩니다. 접근 현장은 승인 시 배정됩니다.</p>}
        </>}
      </>}
      {details&&<><dl><dt>성명 · 직책</dt><dd>{details.manager_name} · {details.position_title}</dd><dt>이메일</dt><dd>{form.email}</dd>
        <dt>업무 구분</dt><dd>{details.requested_area==='safety'?'안전관리':'공사관리'}</dd>
        {details.requested_area==='safety'?<><dt>담당 현장</dt><dd>승인 시 배정</dd></>:<>
        <dt>신청 구분</dt><dd>{modes.find(([k])=>k===form.kind)[1]}</dd><dt>근무처</dt><dd>{details.requested_project_name}</dd></>}
        {form.kind==='new'&&<><dt>시작일</dt><dd>{details.start_date||'미정'}</dd><dt>종료일</dt><dd>{details.end_date||'미정'}</dd></>}</dl>
        <p>인증 메일이 발송되면 이 창에서 번호 6자리를 입력해 주세요. 관리자 승인 후 로그인할 수 있습니다.</p></>}
      {error&&<p role="alert">{error}</p>}
      </main>
    </div>
    <footer><button type="button" disabled={busy} onClick={onBack}>로그인으로 돌아가기</button><div className="wj-actions">
      {step===3&&<button type="button" disabled={busy} onClick={()=>{setPending(null);setToken('');go(0);fail('');}}>다른 이메일로 가입</button>}
      {step>0&&step<3&&<button type="button" disabled={busy} onClick={()=>{go(step-1);fail('');}}>이전</button>}
      <button key={step} disabled={busy||(step===3&&token.length!==6)} className="wj-primary" type="submit">{busy?'처리 중…':step===3?'인증 확인':step===0?'업무 선택 →':step===1?'신청 내용 확인 →':form.kind==='new'?'가입 및 현장 신청':'회원가입 요청'}</button>
    </div></footer>
  </form></Dialog>;
}
