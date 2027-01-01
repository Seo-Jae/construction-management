import {previewScore} from '../../src/utils/safetyScore.js';
const projects=['한라건설 용인금어지구','대우건설 원주푸르지오','현대건설 흑석9구역'];
let current;
export function account(mode){
  const id='demo-'+mode, role=mode==='admin'?'최고관리자':mode==='role'?'담당자':'안전관리자';
  const safety_only=['multi','one','assignment'].includes(mode);
  const sites=mode==='assignment'?[projects[0],projects[2]]:mode==='multi'||mode==='admin'?projects:projects.slice(0,1);
  current={mode,auth_user_id:id,role,account_status:'active',manager_name:'검증담당',safety_only,
    organization_type:mode==='role'?'현장':'본사',sites,project_name:safety_only?null:sites[0]};
  window.riskUploads=[];window.cycles=[];
  window.weekDemo=null;
  window.scoreDemo=null;
  return current;
}
function snapshot(day){
  const sites=current.sites;
  if(current.mode==='assignment'){
    const replay=window.scopeReplay?.[window.assignmentPhase||0]?.find(r=>r.day===day);
    const scope=replay?.sites||sites;
    return {sites:scope,assessments:[],plans:[],
      issues:(replay?.visible_issues||scope).map(site=>({site,id:'test-'+site,name:'범위검증용 지적 사항',by:'검증담당',place:'점검 구역',
        deadline:day,reported:day,state:'미조치',revision:1,need:'점검 결과 확인'}))};
  }
  const issues=sites.flatMap((site,i)=>Array.from({length:[24,16,12][i]},(_,j)=>({
    site,id:site+j,name:['개구부 덮개 고정 미흡','작업발판 단부 난간 누락','통행로 자재 적치','분전반 점검표 미부착','안전표지 훼손'][j%5],
    place:'10'+(j%3+1)+'동 3층',by:'시험 담당',state:j<2?'미조치':j<6?'조치 중':'조치 완료',
    deadline:new Date(Date.parse(day)+86400000*(j-2)).toISOString().slice(0,10),reported:day,
    need:'점검 결과를 등록해 주세요.',revision:1,result:j<6?'':'확인 완료'
  })));
  return {sites,issues,assessments:window.riskUploads,plans:window.cycles};
}
function query(value){
  const q=new Proxy({}, {get(_,k){
    if(k==='then')return cb=>cb({data:value,error:null});
    return ()=>q;
  }});return q;
}
export const registration={submit(){throw Error('Unexpected submission')}};
export const requestPasswordReset=registration.submit;
export const createRecovery=registration.submit;
const user=()=>({id:current?.auth_user_id,email:'preview@example.invalid'});
function channel(topic,options){
  if(!topic.startsWith('safety-assignments:'))return query(null);
  if(!options?.config?.private||topic!=='safety-assignments:'+user().id)throw Error('invalid topic');
  return {on(kind,filter,notify){
    if(kind!=='broadcast'||filter.event!=='refresh')throw Error('invalid subscription');
    return {subscribe(status){
      window.assignmentPhase=0;
      window.assignmentStatus=status;
      window.switchRole=safety=>{
        current={...current,role:safety?'안전관리자':'담당자',organization_type:safety?'본사':'현장',
          safety_only:safety,sites:safety?projects:projects.slice(0,1),project_name:safety?null:projects[0]};
        notify({payload:{}});
      };
      window.assignment=(phase,signal=true)=>{
        window.assignmentPhase=phase;
        current.sites=phase===1?[projects[0]]:[projects[0],projects[2]];
        if(signal)notify({payload:{}});
      };
      status('SUBSCRIBED');
    }};
  }};
}
export const supabase={
  auth:{getUser:async()=>({data:{user:user()}}),getSession:async()=>({data:{session:{user:user()}}})},
  realtime:{setAuth:async()=>{}},channel,removeChannel:async()=>{},storage:{from:name=>name==='safety-assessments'?{
    async upload(key,file){window.testStorage={key,name:file.name,size:file.size};return {error:null}},
    async download(){return {data:new Blob(['test'])}}
  }:query([])},
  from:name=>query(name==='user_profiles'?current:name==='project_registry'?projects.map(project_name=>({project_name})):[]),
  rpc(name,args){
    if(name==='safety_month_score_v1'){
      const {p_action:op,p_input:input,p_month:month}=args;
      const lead=current.mode==='multi',zero=lead;
      const checks=Array(22).fill(true);checks[3]=false;
      const reasons=Array(11).fill('');reasons[1]='점검일 기록 누락';
      const form={checks,reasons,zeroConfirmed:false,zeroNote:''};
      const basis={configured:true,initial:true,due:4,sent:3,onTime:2,issues:zero?0:5,done:zero?0:4,timely:zero?0:3};
      const closed=month<new Date(Date.now()+32400000).toISOString().slice(0,7)+'-01';
      if(current.role==='담당자')return query({mode:'field',published:closed?null:previewScore(basis,form),
        publishedAt:closed?null:new Date().toISOString()});
      if(window.scoreDemo?.month!==month)window.scoreDemo={month,mode:'hq',revision:1,basis,form,closed,lead,assigned:true};
      const row=window.scoreDemo;
      if(op==='draft'){row.form=input.form;row.revision++}
      if(op==='publish'&&lead&&closed){
        row.published=previewScore(row.basis,row.form);row.publishedAt=new Date().toISOString();row.revision++;
      }
      return query({...row});
    }
    if(name==='safety_weekly_v1' && current.mode!=='members'){
      const {p_action:op,p_input:input,p_week:week}=args;
      if(op==='summary')return query({pending:window.weekDemo?.pending.length||0,revision:1});
      const lead=current.mode==='multi';
      if(!window.weekDemo)window.weekDemo={lead,assigned:true,activeFrom:week,leaderName:'안전팀장',stage:lead?'pending':'none',
        body:lead?'합동 점검 결과 및 후속 조치 일정':'',authorName:'안전담당',pending:lead?[week]:[],revision:1,teamRevision:1};
      const row=window.weekDemo;
      if(op==='submit')Object.assign(row,{body:input.safety,own:true,stage:'pending'});
      if(op==='approve')Object.assign(row,{stage:'approved',edit:{safety:row.body},pending:[]});
      if(op==='publish')Object.assign(row,{publishedAt:'test',final:input,edit:input});
      return query({...row});
    }
    if(current.mode==='members'){
      if(name==='safety_weekly_v1'){
        if(args.p_action==='assign')window.assignedSafety=args.p_input.leader;
        return query({leader:window.assignedSafety,revision:0,name:window.assignedSafety?'안전검증':null});
      }
      if(name==='save_construction_role_default_v1') {
        window.savedRole=args;
        return query(args.p_revision+1);
      }
      if(name==='admin_update_user_access_v2'){
        window.savedMember=args;
        return query(null);
      }
      return query(window.memberFixtures[name]??[]);
    }
    if(name==='get_menu_publication_v1')return query({role:current.role,revision:1,rules:{}});
    if(name==='get_my_runtime_access_v2')return query({role:current.role,access_scope:current.mode==='admin'?'all':'selected',runtime_source:'v2',project_names:current.sites,
      department_code:current.safety_only?'safety':'construction',
      permission_template_code:current.safety_only?'hq_safety_portal':'site_construction',
      template_permissions:current.safety_only?[]:['common.main.view','construction.dashboard.view']});
    if(name==='safety_assessment_v1'){
      const {p_site:site,p_data:data,p_action:action}=args;
      if(action==='cycle')window.cycles=[{site,...data,revision:'1'}];
      if(action==='prepare'){
        window.pendingDoc={site,...data,key:'risk-'+window.riskUploads.length,file:data.name};
        return query({key:window.pendingDoc.key});
      }
      if(action==='publish'){
        if(window.testStorage?.key!==data.key)throw Error('missing transfer');
        window.riskUploads=[...window.riskUploads,{...window.pendingDoc,submitted:window.pendingDoc.date}];
      }
      return query({saved:true});
    }
    if(name==='get_safety_workspace'){
      const data=snapshot(args.p_day);
      if(window.delaySafetyRead){
        window.delaySafetyRead=false;
        return {abortSignal(){return new Promise(resolve=>{window.finishLateRead=()=>resolve({data,error:null})})}};
      }
      return query(data);
    }
    if(name==='save_safety_finding'){window.testSave=args;return query('ok')}
    if(name==='approve_safety_signup'){window.testApproval=args;return query(args.p_projects.length)}
    return query([]);
  }
};
export {projects};
