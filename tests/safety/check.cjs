const assert=require('node:assert/strict');
const {join}=require('node:path');
const fs=require('node:fs/promises');

module.exports=async contents=>{
  const run=s=>contents.executeJavaScript(s);
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  contents.on('console-message',e=>{if(e.level==='error')console.log(e.message.slice(0,180))});
  async function wait(expr){
    for(let i=0;i<100;i++){
      if(await run('Boolean('+expr+')'))return;
      await sleep(55);
    }
    throw Error(expr+' / '+await run('document.body.innerText.slice(0,350)'));
  }
  const click=async selector=>{
    const el='document.querySelector('+JSON.stringify(selector)+')';
    await wait(el);await run(el+'.click()');await sleep(120);
  };
  const shape=async(name,scale)=>{
    await sleep(360);await run('document.fonts.ready.then(()=>true)');
    const info=await run(`(()=>{
      const root=document.querySelector('.sf-workspace,.wj-signup,.wj-review');
      const clip=Array.from(document.querySelectorAll('.sf-workspace button,.sf-workspace input,.sf-workspace textarea,.sf-rail .MuiListItemText-primary,.sf-workspace .sf-box,.wj-signup button,.wj-signup input,.sf-workspace h1')).filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>el.outerHTML.slice(0,80));
      return {scale:parseFloat(document.documentElement.style.getPropertyValue('--wooklim-dashboard-scale')),overflow:root.scrollWidth-root.clientWidth,clip,vertical:root.scrollHeight-root.clientHeight}
    })()`);
    if(['signup','review'].includes(name))info.scale=contents.getZoomFactor();
    console.log(name,scale,info);
    assert.ok(Math.abs(info.scale-scale)<0.001);
    assert.ok(info.overflow<=2);
    assert.ok(info.vertical<=2);
    assert.deepEqual(info.clip,[]);
    if(process.env.WL_SAFETY_SHOTS){
      await fs.mkdir(process.env.WL_SAFETY_SHOTS,{recursive:true});
      await contents.capturePage();
      contents.invalidate();
      await run('Promise.race([new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))),new Promise(r=>setTimeout(()=>r(false),800))])');
      await sleep(200);
      assert.equal(await run('!!document.querySelector(".sf-comparison")'),['multi','one'].includes(name));
      const img=await contents.capturePage();
      assert.ok(!img.isEmpty());
      await fs.writeFile(join(process.env.WL_SAFETY_SHOTS,name+'-'+scale*100+'.png'),img.resize({width:1366}).toPNG());
    }
  };
  await wait('window.demo');
  for(const scale of [.9,1]){
    await require('./roles.cjs')({run,click,wait,sleep,shape},scale);
    await require('./assignment.cjs')({run,click,wait,sleep},scale);
    for(const mode of ['one','multi']){
      await run('window.demo("'+mode+'",'+scale+')');
      await wait('document.querySelector(".sf-comparison")');
      assert.equal(await run('document.querySelectorAll(".sf-comparison button").length'),mode==='one'?1:3);
      assert.equal(await run('document.querySelector(".safety-site-select").value'),'');
      assert.ok(await run('document.querySelector(".sf-person").innerText.includes("안전관리자")'));
      assert.equal(await run('document.querySelectorAll(".sf-rail .erp-area-link").length'),5);
      await shape(mode,scale);
      await click('.sf-comparison button');
      await wait('document.querySelector(".sf-donut")');
      await run('(()=>{const el=document.querySelector(".safety-site-select");el.value="";el.dispatchEvent(new Event("change",{bubbles:true}))})()');
      await wait('document.querySelector(".sf-comparison")');
      await require('./risk.cjs')({wait,click,run,shape,sleep},scale,mode);
      await click('.sf-list button.sf-row');
      assert.equal(await run('!!document.querySelector(".sf-panel")'),false);
      await click('.sf-rail [aria-label="부적합조치결과"]');
      await click('.sf-list button.sf-row');
      await wait('document.querySelector(".sf-panel textarea")');
      await shape('results',scale);
      await run(`(()=>{
        const el=document.querySelector('.sf-panel textarea');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'점검 완료');
        el.dispatchEvent(new Event('input',{bubbles:true}));
      })()`);
      await click('.sf-panel .primary');
      await wait('!document.querySelector(".sf-panel") && window.testSave?.p_item.state==="조치 완료" && window.testSave?.p_item.result==="점검 완료"');
      await run('window.testSave=null');
      await click('.sf-filters .primary');
      await wait('document.querySelector(".sf-panel input")');
      assert.equal(await run('document.querySelector(".sf-panel select").value'),mode==='one'?'한라건설 용인금어지구':'');
      await shape('create',scale);
      await click('.sf-immediate input');
      await wait('document.querySelector(".sf-panel").innerText.includes("조치 결과")');
      await click('.sf-immediate input');
      await click('.sf-rail [aria-label="Dashboard"]');
      await wait('document.querySelector(".sf-comparison")');
      await require('./weekly.cjs')({wait,click,run,shape},scale,mode);
    }
    await run('window.demo("admin",'+scale+')');
    await wait('document.querySelector(".erp-nav .sf-rail")===null');
    await sleep(450);
    await click('#management-area-button');
    await wait('Array.from(document.querySelectorAll("[role=menuitem]")).some(el=>el.innerText.includes("안전 관리"))');
    await run('Array.from(document.querySelectorAll("[role=menuitem]")).find(el=>el.innerText.includes("안전 관리")).click()');
    await wait('document.querySelector(".sf-comparison")');
    await run('window.demo("signup",'+scale+')');
    await wait('document.querySelector(".wj-signup")');
    contents.setZoomFactor(scale);
    await run(`Array.from(document.querySelectorAll('.wj-signup input')).forEach((el,i)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,['검증','담당','preview@example.invalid','sample-only','sample-only'][i]);
      el.dispatchEvent(new Event('input',{bubbles:true}));
    })`);
    await click('.wj-primary');
    await click('.wj-modes button:nth-child(2)');
    await shape('signup',scale);
    assert.equal(await run('!!document.querySelector(\'.wj-modes[aria-label="근무처"]\')'),false);
    await click('.wj-primary');
    await wait('document.querySelector(".wj-signup dl")?.innerText.includes("안전관리")');
    await run('window.demo("review",'+scale+')');
    await wait('document.querySelector(".wj-assign")');
    assert.ok(await run('document.querySelector(".wj-assign").innerText.includes("전체 현장")'));
    assert.equal(await run('document.querySelectorAll(".wj-assign input").length'),0);
    await shape('review',scale);
    await click('.wj-primary');
    await click('.wj-primary');
    await wait('window.testApproval?.p_projects.join() === "전체현장"');
    await run('window.testApproval=null');
    await require('./memberDefaults.cjs')({run,click,wait,sleep},scale);
    contents.setZoomFactor(1);
    console.log('Safety desktop passed '+scale*100+'%');
  }
};
