const assert=require('node:assert/strict');

// Change only the fixture's published assignment, keeping one mounted Dashboard.
// Never force a reload, focus or navigation to make the notification assertions pass.
module.exports=async ({run,click,wait,sleep},scale)=>{
  const sites=['한라건설 용인금어지구','현대건설 흑석9구역'];
  const date='2026-12-29';
  const timings=[];
  const tab=t=>click('.sf-rail [aria-label="'+t+'"]');
  const panel=()=>run('!!document.querySelector(".sf-panel")');
  const changeDate=async day=>{
    await run(`(()=>{const input=document.querySelector('.sf-title input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"${day}");
      input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await sleep(100);
  };
  async function scope(count){
    await wait('document.querySelector(".safety-site-select")?.options.length==='+ (count+1));
    assert.deepEqual(await run('Array.from(document.querySelector(".safety-site-select").options,o=>o.value).filter(Boolean).sort()'),sites.slice(0,count));
    assert.ok(await run('document.querySelector(".sf-person").innerText.includes("'+count+'개 현장")'));
    if(count===1)assert.equal(await run('document.querySelector(".sf-workspace").innerText.includes("흑석9구역")'),false);
  }
  const assign=async phase=>{
    const at=Date.now();
    await run('window.assignment('+phase+')');
    await scope(phase===1?1:2);
    timings.push(Date.now()-at);
  };
  async function comparison(count){
    assert.equal(await run('document.querySelectorAll(".sf-comparison button").length'),count);
    assert.equal(await run('!!document.querySelector(".sf-donut")'),false);
  }
  const rows=async count=>assert.equal(await run('document.querySelectorAll(".sf-list button.sf-row").length'),count);
  const sameDay=async()=>assert.equal(await run('document.querySelector(".sf-title input").value'),date);
  const replay=process.env.WL_ASSIGNMENT_REPLAY?JSON.parse(process.env.WL_ASSIGNMENT_REPLAY):null;
  await run('window.scopeReplay='+JSON.stringify(replay)+';window.demo("assignment",'+scale+')');
  await wait('document.querySelectorAll(".sf-comparison button").length===2 && window.assignment');
  await sleep(180);
  await scope(2);
  await assign(1);await comparison(1);
  await assign(2);await comparison(2);
  await run('Array.from(document.querySelectorAll(".sf-comparison button")).find(b=>b.innerText.includes("흑석9구역")).click()');
  await wait('document.querySelector(".sf-donut")');
  await assign(1);await comparison(1);
  await assign(2);await comparison(2);
  assert.equal(await run('document.querySelector(".safety-site-select").value'),'');
  await tab('근로계약서 조회');
  await changeDate(date);
  await rows(3);
  await click('.sf-list button.sf-row');
  assert.ok(await panel());
  await assign(1);await sameDay();await rows(0);assert.ok(!await panel());
  await assign(2);await sameDay();await rows(3);assert.ok(!await panel());
  if(replay){
    await changeDate('2026-07-16');
    await wait('document.querySelector(".sf-list footer")?.innerText.includes("총 16건")');
    await click('.sf-filters button:last-child');
    await wait('document.querySelector(".sf-list footer")?.innerText.includes("총 39건")');
    await assign(1);await assign(2);
    assert.ok(await run('document.querySelector(".sf-list footer").innerText.includes("총 39건")'));
    await changeDate(date);
  }
  await tab('부적합조치결과');await rows(2);
  await run('Array.from(document.querySelectorAll(".sf-list button.sf-row")).find(b=>b.innerText.includes("흑석9구역")).click()');
  await wait('document.querySelector(".sf-panel textarea")');
  await assign(1);await rows(1);assert.ok(!await panel());
  await assign(2);await rows(2);assert.ok(!await panel());
  await click('.sf-filters .primary');
  await run('(()=>{const el=document.querySelector(".sf-panel select");el.value="현대건설 흑석9구역";el.dispatchEvent(new Event("change",{bubbles:true}))})()');
  await assign(1);assert.ok(!await panel());
  await assign(2);assert.ok(!await panel());
  // An unrelated site's draft must survive the same change.
  await click('.sf-filters .primary');
  await run(`(()=>{
    const el=document.querySelector('.sf-panel select');el.value="한라건설 용인금어지구";el.dispatchEvent(new Event('change',{bubbles:true}));
    const input=document.querySelector('.sf-panel input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"점검 중");
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await assign(1);
  assert.equal(await run('document.querySelector(".sf-panel input").value'),'점검 중');
  assert.equal(await run('document.querySelector(".sf-panel select").options.length'),2);
  await assign(2);
  assert.equal(await run('document.querySelector(".sf-panel select").options.length'),3);
  await run('window.demo("one",'+scale+')');await wait('document.querySelectorAll(".sf-comparison button").length===1');
  await run('window.demo("assignment",'+scale+')');await wait('document.querySelectorAll(".sf-comparison button").length===2');
  await sleep(160);
  await run('window.assignment(1,false)');
  await click('.sf-title [aria-label="안전관리 새로고침"]');
  await scope(1);await comparison(1);
  await run('window.assignment(2,false);window.assignmentStatus("SUBSCRIBED")');
  await scope(2);await comparison(2);
  // A pre-revocation response completing last cannot reintroduce removed sites.
  await run('window.delaySafetyRead=true;window.finishLateRead=null;window.assignment(2)');
  await wait('window.finishLateRead');
  await assign(1);await run('window.finishLateRead()');await sleep(90);
  await scope(1);await comparison(1);
  console.log('Assignment checks passed',scale,'notification render ms',Math.min(...timings),Math.max(...timings));
};
