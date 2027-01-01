const assert=require('node:assert/strict');

module.exports=async ({run,click,wait,sleep,shape},scale)=>{
  await run('window.demo("role",'+scale+')');
  const construction='document.querySelector("#management-area-button")?.innerText.includes("공사 관리") && !document.querySelector(".sf-workspace")';
  const enter=async()=>{
    assert.ok(await run('Math.abs(parseFloat(document.documentElement.style.getPropertyValue("--wooklim-dashboard-scale"))-'+scale+')<0.001'));
    await click('#management-area-button');
    const item='Array.from(document.querySelectorAll("[role=menuitem]")).find(e=>e.innerText.includes("안전 관리"))';
    await wait(item+'?.getAttribute("aria-disabled")!=="true" && ('+item+')');
    await run(item+'.click()');
    await wait('document.querySelectorAll(".sf-comparison button").length===1');
    assert.equal(await run('document.querySelectorAll(".sf-rail .erp-area-link").length'),4);
    assert.ok(!await run('!!document.querySelector(\'.sf-rail [aria-label="주간업무보고"]\')'));
    assert.ok(await run('document.querySelector(".sf-comparison").innerText.includes("용인금어")'));
    assert.equal(await run('document.querySelector(".safety-site-select").options.length'),2);
    await click('.sf-rail [aria-label="부적합조치결과"]');
    await wait('document.querySelector(".sf-list .sf-row[aria-expanded]")');
    assert.ok(await run('document.querySelector(".sf-filters .primary")!==null'));
    await click('.sf-filters .primary');
    assert.equal(await run('document.querySelector(".sf-panel select").options.length'),2);
    await click('.sf-panel [aria-label="상세 닫기"]');
    await click('.sf-list button.sf-row');
    await wait('document.querySelector(".sf-panel textarea")');
  };
  await wait(construction);
  await sleep(420);
  await enter();
  for(let cycle=0;cycle<2;cycle++){
    const start=Date.now();
    await run('window.switchRole(true)');
    await wait('document.querySelectorAll(".sf-comparison button").length===3');
    assert.ok(await run('Math.abs(parseFloat(document.documentElement.style.getPropertyValue("--wooklim-dashboard-scale"))-'+scale+')<0.001'));
    assert.ok(!await run('!!document.querySelector(".sf-panel")'));
    assert.ok(await run('document.querySelector(".sf-person").innerText.includes("안전관리자")'));
    assert.equal(await run('document.querySelector(".safety-site-select").options.length'),4);
    await click('#management-area-button');
    assert.equal(await run('document.querySelectorAll("[role=menuitem]").length'),1);
    await run('document.querySelector("[role=menuitem]").click()');
    await click('.sf-rail [aria-label="부적합조치결과"]');
    await click('.sf-filters .primary');
    await wait('document.querySelector(".sf-panel select")?.options.length===4');
    await run('window.switchRole(false)');
    await wait(construction);
    await wait('document.body.innerText.includes("Dashboard")');
    assert.equal(await run('!!document.querySelector(".sf-panel")'),false);
    console.log('Role round trip',scale,cycle,Date.now()-start);
    if(!cycle)await sleep(260);
  }
  await enter();
  await require('./score.cjs')({run,click,wait,shape},scale,'field');
  await click('.sf-rail [aria-label="Dashboard"]');
  await wait('document.querySelector(".sf-comparison")');
  await click('#management-area-button');
  await run('Array.from(document.querySelectorAll("[role=menuitem]")).find(e=>e.innerText.includes("공사 관리")).click()');
  await wait(construction);
  await sleep(200);
};
