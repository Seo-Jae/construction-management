const assert=require('node:assert/strict');

module.exports=async({run,click,wait,shape},scale,mode)=>{
  await click('.sf-rail [aria-label="현장 평가표"]');
  await wait('document.querySelector(".sc")');
  if(await run('!!document.querySelector(".sc-projects button")'))await click('.sc-projects button');
  await wait('document.querySelector(".sc-top")');
  const fit=async name=>{
    await shape(name,scale);
    const issues=await run(`[...document.querySelectorAll('.sc-body,.sc-body select,.sc-top,.sc-review,.sc-stat,.sc-reason')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)`);
    assert.deepEqual(issues,[]);
  };
  if(mode==='field'){
    assert.ok(!await run('!!document.querySelector(".sc-panels :is(select,input,textarea),.sc-save,.sc-final")'));
    assert.ok(await run('document.querySelector(".sc-hq").innerText.includes("점검일 기록 누락")'));
    await fit('score-field');
    await click('.sc [aria-label="이전 평가월"]');
    await wait('document.querySelector(".sc .sf-empty")?.innerText.includes("확정된 평가 결과가 없습니다")');
    return;
  }
  await wait('document.querySelectorAll(".sc-review select").length===22');
  if(mode==='one'){
    assert.ok(!await run('!!document.querySelector(".sc-final")'));
    await wait('!document.body.innerText.includes("팀장에게 결재를 요청했습니다.")');
    await fit('score-review');
    return;
  }
  assert.ok(await run('document.querySelector(".sc-final").disabled'));
  await click('.sc [aria-label="이전 평가월"]');
  await wait('window.scoreDemo.closed && document.querySelector(".sc-zero input")');
  assert.ok(await run('document.querySelector(".sc-final").disabled'));
  await fit('score-zero');
  await click('.sc-zero input');
  await run(`(()=>{
    const t=document.querySelector('.sc-zero textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'현장 점검표 대조 완료');
    t.dispatchEvent(new Event('input',{bubbles:true}));
    const s=document.querySelector('.sc-review select');s.value='false';s.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await wait('document.querySelectorAll(".sc-reason").length===2');
  await click('.sc-save');
  await wait('window.scoreDemo.revision===2');
  assert.ok(await run('document.querySelector(".sc-final").disabled'));
  await run(`(()=>{
    const t=document.querySelector('.sc-reason');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(t,'예방 조치 기록 미흡');
    t.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await click('.sc-save');
  await wait('!document.querySelector(".sc-final").disabled');
  await fit('score-lead');
  await click('.sc-final');
  await click('dialog.erp-question[open] button:last-child');
  await wait('window.scoreDemo.published && !document.querySelector(".sc-save")');
  assert.equal(await run('window.scoreDemo.published.total'),87.5);
  await fit('score-final');
  await run(`(()=>{
    const el=document.querySelector('.safety-site-select');
    el.value='';el.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await wait('document.querySelectorAll(".sc-projects button").length===3');
};
