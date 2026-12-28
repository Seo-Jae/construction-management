import {useState} from 'react';
import {Autocomplete,Dialog,TextField} from '@mui/material';
import {submitRegistration} from '../supabaseClient';
import {signupMetadata, projectKey} from '../utils/signupRequest.js';
import './Signup.css';

const initial={managerName:'',positionTitle:'',email:'',password:'',passwordConfirm:'',kind:'existing',
  projectName:'',contractor:'',site:'',later:true,start:'',end:''};
const modes=[['existing','기존 현장'],['new','신규 현장'],['hq','본사']];
const steps=['기본 정보','근무 현장','신청 확인'];

export default function SignupWizard({projects,loading,projectError,onBack,onSuccess}) {
  const [form,set]=useState(initial);
  const [step,go]=useState(0);
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const edit=(key,value)=>{set(prev=>({...prev,[key]:value}));fail('');};
  const field=(key,label,type='text',maxLength=80,autoComplete='off')=>
    <label>{label}<input type={type} autoFocus={key==='managerName'} required={type!=='date'} value={form[key]}
      autoComplete={autoComplete} maxLength={maxLength} onChange={e=>edit(key,e.target.value)}/></label>;
  const requested=form.contractor.trim()+' '+form.site.trim();
  const duplicate=projects.find(p=>projectKey(p)===projectKey(requested));
  const submit=async event=>{
    event.preventDefault();
    if(busy)return;
    fail('');
    try{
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
      const duplicateEmail=await submitRegistration({email,password:form.password,options:{emailRedirectTo:window.location.origin,data}});
      onSuccess(email,duplicateEmail);
    }catch(e){
      fail(e.status ? (e.status===429?'신청이 많습니다. 잠시 후 다시 시도해 주세요.':'가입을 접수하지 못했습니다. 이메일과 신청 정보를 확인해 주세요.') : e.message);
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
      <aside><h2>회원가입</h2>{steps.map((t,i)=><div key={t} aria-current={step===i?'step':undefined}><b>{i<step?'✓':i+1}</b>{t}</div>)}
        <svg viewBox="0 0 160 110" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="M0 103h160M6 103V59l18-6 13 4v46M24 53v50M38 103V18L68 8l25 9v86M68 8v95M87 103V49l25-8 21 8v54M112 41v62M134 65l13-4 11 4v38M147 61v42"/>
          {[0,1,2,3,4,5,6,7].map(i=><path key={i} transform={'translate(0 '+i*10+')'} d="M45 23l16-5M75 20l11 4"/>)}
        </svg>
      </aside>
      <main><div className="wj-line"><h2>{['기본 정보 입력','근무처 선택','신청 내용 확인'][step]}</h2>{step>0&&<span>{form.managerName} · {form.positionTitle}</span>}</div>
      {!step&&<>
        <div className="wj-pair">{field('managerName','이름','text',40,'name')}{field('positionTitle','직책','text',40)}</div>
        {field('email','이메일 아이디','email',254,'email')}
        {field('password','비밀번호 (8자 이상)','password',128,'new-password')}
        {field('passwordConfirm','비밀번호 확인','password',128,'new-password')}
      </>}
      {step===1&&<>
        <div className="wj-modes">{modes.map(([key,name])=><button key={key} type="button" aria-pressed={key===form.kind} onClick={()=>edit('kind',key)}>{name}</button>)}</div>
        {form.kind==='existing'&&<>
          <Autocomplete size="small" options={projects} value={form.projectName||null} loading={loading}
            onChange={(_,p)=>edit('projectName',p||'')} filterOptions={(opts,s)=>opts.filter(t=>projectKey(t).includes(projectKey(s.inputValue)))}
            noOptionsText="일치하는 현장이 없습니다." loadingText="현장 조회 중" renderInput={params=><TextField {...params} label="근무 현장 검색" placeholder="건설사 또는 현장명"/>}/>
          {projectError&&<p role="alert">{projectError}</p>}
          <p>목록에 없는 현장은 신규 현장에서 개설을 신청하세요.</p>
        </>}
        {form.kind==='new'&&<>
          <div className="wj-pair">{field('contractor','건설사명','text',50)}{field('site','현장명','text',80)}</div>
          {duplicate&&<button type="button" onClick={()=>{edit('projectName',duplicate);edit('kind','existing');}}>등록된 {duplicate} 선택</button>}
          <div className="wj-line"><b>공사기간 <small>선택</small></b><label className="wj-opt"><input type="checkbox" checked={form.later} onChange={e=>edit('later',e.target.checked)}/>나중에 입력</label></div>
          <fieldset className="wj-pair" disabled={form.later}>{field('start','시작일','date')}{field('end','종료일','date')}</fieldset>
          <p>확정된 날짜만 입력해도 됩니다. 승인 후 담당자가 Dashboard에서 공사기간과 골구도를 설정할 수 있습니다.</p>
        </>}
        {form.kind==='hq'&&<p>근무처는 본사로 지정됩니다. 접근 현장은 승인 시 배정됩니다.</p>}
      </>}
      {details&&<><dl><dt>성명 · 직책</dt><dd>{details.manager_name} · {details.position_title}</dd><dt>이메일</dt><dd>{form.email}</dd>
        <dt>신청 구분</dt><dd>{modes.find(([k])=>k===form.kind)[1]}</dd><dt>근무처</dt><dd>{details.requested_project_name}</dd>
        {form.kind==='new'&&<><dt>시작일</dt><dd>{details.start_date||'미정'}</dd><dt>종료일</dt><dd>{details.end_date||'미정'}</dd></>}</dl>
        <p>승인 후 로그인할 수 있습니다. 인증메일이 발송되면 메일의 링크를 먼저 눌러 주세요.</p></>}
      {error&&<p role="alert">{error}</p>}
      </main>
    </div>
    <footer><button type="button" disabled={busy} onClick={onBack}>로그인으로 돌아가기</button><div className="wj-actions">
      {step>0&&<button type="button" disabled={busy} onClick={()=>{go(step-1);fail('');}}>이전</button>}
      <button key={step} disabled={busy} className="wj-primary" type="submit">{busy?'접수 중…':step===0?'근무처 선택 →':step===1?'신청 내용 확인 →':form.kind==='new'?'가입 및 현장 신청':'회원가입 요청'}</button>
    </div></footer>
  </form></Dialog>;
}
