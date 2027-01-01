const assert=require('node:assert/strict');
module.exports=async({wait,click,run,shape},scale,mode)=>{
  await click('.sf-rail [aria-label="주간업무보고"]');
  await wait('document.querySelector(".sw-main textarea")');
  await wait('!document.body.innerText.includes("조치를 완료했습니다.")');
  assert.equal(await run('!!document.querySelector(".safety-site-select")'),false);
  const input=async(selector,text)=>run(`(()=>{
    const el=document.querySelector('${selector}');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'${text}');
    el.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  const yes=async()=>click('dialog.erp-question[open] button:last-child');
  if(mode==='one'){
    assert.equal(await run('document.querySelector(".sw").innerText.includes("하자")'),false);
    await input('.sw-main textarea','안전 순회 점검');
    await shape('weekly-writer',scale);
    await click('.sw-foot .primary');
    await yes();
    await wait('document.querySelector(".sw-main textarea").readOnly && window.weekDemo.stage==="pending"');
    assert.equal(await run('window.weekDemo.body'),'안전 순회 점검');
  }else{
    await shape('weekly-approval',scale);
    assert.ok(await run('Array.from(document.querySelectorAll(".sw-week-scroll,.sw-review,.sw-repairs .sw-fields")).every(el=>el.offsetWidth-el.clientWidth<=2 && el.scrollHeight<=el.clientHeight+2)'));
    await click('.sw-review .primary');await yes();
    await wait('document.querySelector(".sw-main textarea").value.includes("합동 점검")');
    assert.equal(await run('document.querySelectorAll(".sw-day").length'),7);
    assert.ok(await run(`(()=>{
      const days=Array.from(document.querySelectorAll('.sw-day'));
      const grid=document.querySelector('.sw-week-scroll');
      return grid.scrollWidth<=grid.clientWidth+1 && days.every((el,i)=>{
        const date=el.querySelector('b').getBoundingClientRect(),cell=el.querySelector('textarea').getBoundingClientRect();
        return date.top===days[0].getBoundingClientRect().top && cell.top>=date.bottom-1 &&
          cell.width>100 && cell.height>=60 && (!i||date.left>days[i-1].getBoundingClientRect().left);
      });
    })()`));
    assert.ok(!await run('!!window.weekDemo.final'));
    await input('.sw-day textarea','세대 보수 일정 확인');
    await input('.sw-day:nth-child(4) textarea','점검 결과 취합');
    await input('.sw-day:last-child textarea','다음 주 일정 확인');
    await input('[aria-label="하자보수 특이사항"]','보수 일정 검토');
    await shape('weekly-lead',scale);
    await click('.sw-foot .primary');await yes();
    await wait('window.weekDemo.publishedAt');
    assert.deepEqual(await run('window.weekDemo.final.schedule'),['세대 보수 일정 확인','','','점검 결과 취합','','','다음 주 일정 확인']);
    assert.equal(await run('window.weekDemo.final.repair'),'보수 일정 검토');
    await click('.sf-rail [aria-label="현장 평가표"]');
    await wait('!document.body.innerText.includes("함께 반영했습니다.")');
    await wait('document.querySelectorAll(".sw-score input").length===5');
    await shape('weekly-score',scale);
  }
  await click('.sf-rail [aria-label="Dashboard"]');
  await wait('document.querySelector(".sf-comparison")');
};
