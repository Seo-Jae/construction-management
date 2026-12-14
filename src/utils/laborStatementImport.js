import {readStatementWorkbook} from './laborStatementExcel.js';

export function prepareStatementImport(){
  try{
    const worker=new Worker(new URL('./laborStatementImport.worker.js',import.meta.url),{type:'module'});
    const prepared={worker,failed:false};
    worker.addEventListener('error',event=>{
      event.preventDefault();
      prepared.failed=true;
    });
    return prepared;
  }catch{
    return null;
  }
}

export async function readStatementFile(file,projectName,report,prepared=prepareStatementImport()){
  if(prepared){
    const {worker}=prepared;
    try{
      const result=prepared.failed?null:await new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>{
          if(data.error)reject(new Error(data.error));
          else if(data.result)resolve(data.result);
          else report(data.percent,data.detail);
        };
        worker.onerror=event=>{event.preventDefault();resolve(null);};
        worker.onmessageerror=()=>resolve(null);
        worker.postMessage({file,projectName});
      });
      if(result)return result;
    }finally{
      worker.terminate();
    }
  }
  report(20,'엑셀 파일을 읽고 있습니다.');
  const buffer=await file.arrayBuffer();
  return readStatementWorkbook(buffer,projectName,{
    forEditor:true,onWorkbookLoaded:()=>report(65,'품목과 수량·단가를 확인하고 있습니다.'),
  });
}
