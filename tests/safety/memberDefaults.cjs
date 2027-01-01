const assert=require('node:assert/strict');

module.exports=async ({run,wait,click,sleep},scale)=>{
  const key='claim.statement.view';
  const member={role:'담당자',organization_type:'현장',auth_user_id:'site-demo',account_status:'active',
    manager_name:'검증담당',position_title:'부장',project_name:'현장A',project_names:['현장A','현장B']};
  const fixture={
    admin_list_user_accounts:[member,
      {role:'안전관리자',manager_name:'안전검증',organization_type:'본사',account_status:'active',auth_user_id:'safety-demo'},
      {role:'최고관리자',manager_name:'최고검증',organization_type:'본사',account_status:'active',auth_user_id:'super'}],
    list_registration_projects:member.project_names,
    signup_review_list:{pending:[],delegates:[]},
    admin_list_user_access_v2:[{...member,department_code:'construction',access_scope:'selected',
      project_access:member.project_names.map(project_name=>({project_name,is_active:true})),
      permission_template_code:'site_construction',permission_overrides:[{permission_key:key,scope_key:'현장B',effect:'allow'}]}],
    admin_get_access_catalog_v2:{
      departments:[{code:'construction',name:'공사',organization_type:'공통'}],
      templates:[{code:'hq_construction',name:'본사 공사담당',organization_type:'본사',department_code:'construction'},
        {code:'site_construction',name:'현장 공사담당',organization_type:'현장',department_code:'construction'}],
      permissions:[{permission_key:key,menu_label:'기성내역서',action_label:'조회'}],
      template_permissions:[{template_code:'site_construction',permission_key:key}],
      role_defaults:{관리자:{rules:{},revision:2},담당자:{rules:{[key]:'deny'},revision:1}},
      excluded_reviewers:[member.auth_user_id],
    },
  };
  const button=async (scope,text)=>{
    const expr='Array.from(document.querySelectorAll('+JSON.stringify(scope+' button')+')).find(b=>b.innerText.trim()==='+JSON.stringify(text)+'&&!b.disabled)';
    await wait(expr);await run(expr+'.click()');await sleep(340);
  };
  await run('window.savedRole=window.savedMember=null; window.memberFixtures='+JSON.stringify(fixture)+'; window.demo("members",'+scale+')');
  await wait('document.querySelector(".um-default-action")');
  assert.equal(await run('document.body.innerText.includes("결재자 관리")||document.body.innerText.includes("권한 복사")'),false);
  await button('.um-toolbar','기본 권한 설정');
  await button('.um-defaults nav','관리자');
  await click('.um-defaults .um-expand');
  await click('.um-defaults summary');
  await run('(()=>{const el=document.querySelector(".um-defaults .um-action select");el.value="allow";el.dispatchEvent(new Event("change",{bubbles:true}))})()');
  assert.deepEqual(await run('Array.from(document.querySelectorAll(".um-defaults button,.um-toolbar button,.um-defaults,.um-default-action")).filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.innerText)'),[]);
  await button('.um-dialog .MuiDialogActions-root','기본 권한 저장');
  await button('.um-dialog:not([aria-hidden="true"]) .MuiDialogActions-root','기본 권한 저장');
  await wait('window.savedRole && !document.querySelector(".um-defaults")');
  assert.deepEqual(await run('window.savedRole'),{p_role:'관리자',p_revision:2,p_rules:{[key]:'allow'}});
  await button('.um-default-action','비교 후 적용');
  await button('.um-dialog .MuiDialogActions-root','변경안 적용');
  assert.equal(await run('window.savedMember'),null);
  await button('.um-panel footer','변경 저장');
  await button('.um-dialog .MuiDialogActions-root','변경 저장');
  await wait('window.savedMember');
  const saved=await run('window.savedMember');
  assert.deepEqual(saved.p_project_names,member.project_names);
  assert.equal(saved.p_permission_overrides.length,2);
  assert.ok(saved.p_permission_overrides.some(o=>o.scope_key==='현장B'&&o.effect==='allow'));
  assert.ok(saved.p_permission_overrides.some(o=>o.scope_key==='*'&&o.effect==='deny'));
  await wait('Array.from(document.querySelectorAll("tbody tr")).some(tr=>tr.innerText.includes("안전검증"))');
  await run('Array.from(document.querySelectorAll("tbody tr")).find(tr=>tr.innerText.includes("안전검증")).click()');
  await wait('document.body.innerText.includes("안전팀장 지정")');
  await button('.um-callout','안전팀장 지정');
  await click('dialog.erp-question[open] button:last-child');
  await wait('window.assignedSafety==="safety-demo"');
  await button('.um-callout','팀장 지정 해제');
  await click('dialog.erp-question[open] button:last-child');
  await wait('window.assignedSafety===null');
  console.log('Role defaults and safety leader passed',scale);
};
