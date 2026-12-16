import {readStatementWorkbook} from './laborStatementExcel.js';
import {readLaborInput} from './laborWorkbookExcel.js';

const report=(percent,detail)=>self.postMessage({percent,detail});

self.onmessage=async ({data:{file,projectName,kind}})=>{
  try{
    report(20,'엑셀 파일을 읽고 있습니다.');
    const result=kind==='workers'?await readLaborInput(file,kind,report):
      await readStatementWorkbook(await file.arrayBuffer(),projectName,{
        forEditor:true,onWorkbookLoaded:()=>report(65,'품목과 수량·단가를 확인하고 있습니다.'),
      });
    self.postMessage({result});
  }catch(error){
    self.postMessage({error:error.message||String(error)});
  }
};
