import {checkRiskFile} from './safetyWorkspace.js';

const bucket='safety-assessments';
async function action(client,site,type,params){
  const {data,error}=await client.rpc('safety_assessment_v1',{p_site:site,p_action:type,p_data:params});
  if(error){
    if(error.code==='42501')throw Error('이 현장에 대한 안전관리 권한을 확인해 주세요.');
    if(['P0001','23505','40001'].includes(error.code))throw Error(error.message);
    throw Error('평가 정보를 저장하지 못했습니다. 입력 사항과 연결 상태를 확인해 주세요.');
  }
  return data;
}
export async function saveCycle(client,site,start,days,revision){
  const response=await action(client,site,'cycle',{start,days,revision});
  if(!response?.saved)throw Error('주기 설정을 확인하지 못했습니다.');
}
export async function uploadAssessment(client,site,period,date,file){
  if(!file)throw Error('평가 결과 파일을 선택해 주세요.');
  const warning=checkRiskFile(file);
  if(warning)throw Error(warning);
  const {key}=await action(client,site,'prepare',{
    kind:period?'recurring':'initial',start:period?.start,end:period?.end,date,name:file.name,size:file.size,
  });
  if(!key)throw Error('업로드 경로를 확인하지 못했습니다.');
  const store=client.storage.from(bucket);
  const {error}=await store.upload(key,file,{upsert:false,cacheControl:'0'});
  if(error)throw Error('파일 전송에 실패했습니다. 연결 상태와 파일을 확인해 주세요.');
  try{
    const saved=await action(client,site,'publish',{key});
    if(!saved?.saved)throw Error('제출 결과를 확인할 수 없습니다. 새로고침 후 확인해 주세요.');
  }catch(error){
    // Storage only permits removal of an unregistered object owned by this uploader.
    try{await store.remove([key])}catch{ /* retain the original error */ }
    throw error;
  }
}

export async function getAssessment(client,doc){
  const {data,error}=await client.storage.from(bucket).download(doc.key);
  if(error||!data)throw Error('파일을 받을 수 없습니다. 접근 권한과 연결 상태를 확인해 주세요.');
  const url=URL.createObjectURL(data);
  const link=document.createElement('a');
  link.href=url;
  link.download=doc.file;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
