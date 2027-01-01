const assert=require('node:assert/strict');
module.exports=async({wait,click,run,shape},scale,mode)=>{
  const days=mode==='one'?7:14;
  assert.equal(await run('/출역|계약 확인|근로계약/.test(document.querySelector(".sf-workspace").innerText+document.querySelector(".sf-rail").innerText)'),false);
  await click('.sf-risk-notice button');
  await click('.sf-risk button.sf-row');
  await wait('document.querySelector(".sf-assess-panel")');
  await click('.sf-assess-panel .sf-between:not(.sf-report .sf-between) .sf-control');
  await wait('document.querySelector(".sf-weeks")');
  await run(`(()=>{
    const day=document.querySelector('.sf-title input').value;
    const input=document.querySelector('.sf-panel input[type=date]');
    const start=new Date(Date.parse(day)-(${days}+1)*86400000).toISOString().slice(0,10);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,start);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await click('.sf-weeks button:nth-child('+(days/7)+')');
  await shape('cycle',scale);
  await click('.sf-panel .primary');
  await wait('document.querySelector(".sf-history")');
  assert.equal(await run('window.cycles[0].days'),days);
  assert.ok(await run('document.querySelector(".sf-panel").innerText.includes("2회차")'));
  const submit=async(selector,name)=>{
    await click(selector);
    await wait('document.querySelector(".sf-panel input[type=file]")');
    await run(`(()=>{
      const input=document.querySelector('.sf-panel input[type=file]');
      const transfer=new DataTransfer();
      transfer.items.add(new File(['fixture'],'${name}',{type:'application/pdf'}));
      input.files=transfer.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await shape('upload',scale);
    await click('.sf-panel .primary');
    await wait('document.querySelector(".sf-assess-panel").innerText.includes("'+name+'")');
  };
  await submit('.sf-panel .sf-report button','최초평가.pdf');
  await submit('.sf-fields>.sf-report:nth-of-type(3) button','수시평가.pdf');
  await submit('.sf-history .sf-report button','이전평가.pdf');
  await wait('document.querySelector(".sf-history").innerText.includes("미제출 0건")');
  assert.deepEqual(await run('window.riskUploads.map(d=>d.kind)'),['initial','recurring','recurring']);
  await shape('assessments',scale);
  console.log('Assessment uploads passed',scale,days);
};
