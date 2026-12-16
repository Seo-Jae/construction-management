import {readStatementWorkbook} from './laborStatementExcel.js';
import {readLaborInput} from './laborWorkbookExcel.js';

export function prepareLaborExcelImport(){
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

async function readInWorker(prepared,payload,report){
  if(!prepared)return null;
  const {worker}=prepared;
  try{
    if(prepared.failed)return null;
    return await new Promise((resolve,reject)=>{
      worker.onmessage=({data})=>{
        if(data.error)reject(new Error(data.error));
        else if(data.result)resolve(data.result);
        else report(data.percent,data.detail);
      };
      worker.onerror=event=>{event.preventDefault();resolve(null);};
      worker.onmessageerror=()=>resolve(null);
      worker.postMessage(payload);
    });
  }finally{worker.terminate();}
}

export async function readStatementFile(file,projectName,report,prepared=prepareLaborExcelImport()){
  const result=await readInWorker(prepared,{file,projectName},report);
  if(result)return result;
  report(20,'엑셀 파일을 읽고 있습니다.');
  const buffer=await file.arrayBuffer();
  return readStatementWorkbook(buffer,projectName,{
    forEditor:true,onWorkbookLoaded:()=>report(65,'품목과 수량·단가를 확인하고 있습니다.'),
  });
}

export async function readWorkerFile(file,report,prepared=prepareLaborExcelImport()){
  const result=await readInWorker(prepared,{file,kind:'workers'},report);
  return result??readLaborInput(file,'workers',report);
}
