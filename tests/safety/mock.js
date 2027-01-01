const projects=['한라건설 용인금어지구','대우건설 원주푸르지오','현대건설 흑석9구역'];
let current;
export function account(mode){
  const id='demo-'+mode, role=mode==='admin'?'최고관리자':'안전관리자';
  const safety_only=['multi','one'].includes(mode);
  const sites=mode==='multi'||mode==='admin'?projects:projects.slice(0,1);
  current={mode,auth_user_id:id,role,account_status:'active',manager_name:'검증담당',safety_only,
    organization_type:'본사',sites,project_name:safety_only?null:sites[0]};
  return current;
}
function snapshot(day){
  const sites=current.sites;
  const issues=sites.flatMap((site,i)=>Array.from({length:[24,16,12][i]},(_,j)=>({
    site,id:site+j,name:['개구부 덮개 고정 미흡','작업발판 단부 난간 누락','통행로 자재 적치','분전반 점검표 미부착','안전표지 훼손'][j%5],
    place:'10'+(j%3+1)+'동 3층',by:'시험 담당',state:j<2?'미조치':j<6?'조치 중':'조치 완료',
    deadline:new Date(Date.parse(day)+86400000*(j-2)).toISOString().slice(0,10),reported:day,
    need:'점검 결과를 등록해 주세요.',revision:1,result:j<6?'':'확인 완료'
  })));
  const workers=sites.flatMap((site,i)=>Array.from({length:[86,62,43][i]},(_,j)=>({
    site,id:site+'w'+j,name:'예시 근로자 '+(j+1),trade:'경량벽체',present:true,
    status:j<3?'missing':j===3?'pdf_generated':'manager_confirmed'
  })));
  return {sites,reports:sites,issues,workers};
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
export const supabase={
  auth:{getUser:async()=>({data:{user:user()}}),getSession:async()=>({data:{session:{user:user()}}})},
  channel:()=>query(null),removeChannel:async()=>{},storage:{from:()=>query([])},
  from:name=>query(name==='user_profiles'?current:name==='project_registry'?projects.map(project_name=>({project_name})):[]),
  rpc(name,args){
    if(name==='get_menu_publication_v1')return query({role:current.role,revision:1,rules:{}});
    if(name==='get_my_runtime_access_v2')return query({role:current.role,access_scope:current.mode==='admin'?'all':'selected',runtime_source:'v2',project_names:current.sites,
      permission_template_code:current.safety_only?'hq_safety_portal':'site_construction',
      template_permissions:current.safety_only?[]:['common.main.view','construction.dashboard.view']});
    if(name==='get_safety_workspace')return query(snapshot(args.p_day));
    if(name==='save_safety_finding'){window.testSave=args;return query('ok')}
    if(name==='approve_safety_signup'){window.testApproval=args;return query(args.p_projects.length)}
    return query([]);
  }
};
export {projects};
