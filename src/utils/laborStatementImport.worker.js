import {readStatementWorkbook} from './laborStatementExcel.js';

self.onmessage=async ({data:{file,projectName}})=>{
  try{
    self.postMessage({percent:20,detail:'엑셀 파일을 읽고 있습니다.'});
    const buffer=await file.arrayBuffer();
    const result=await readStatementWorkbook(buffer,projectName,{
      forEditor:true,
      onWorkbookLoaded:()=>self.postMessage({percent:65,detail:'품목과 수량·단가를 확인하고 있습니다.'}),
    });
    self.postMessage({result});
  }catch(error){
    self.postMessage({error:error.message||String(error)});
  }
};
