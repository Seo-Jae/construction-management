import {useEffect,useState} from 'react';
import {supabase} from '../supabaseClient';

const table='labor_workbook_process_links';
const emptyLinks=new Map();

async function readLinks(projectName){
  const {data,error}=await supabase.from(table).select('site_process,process_code').eq('project_name',projectName);
  if(error)throw error;
  return new Map(data.map(row=>[row.site_process,row.process_code]));
}

export function useConstructionProcessLinks(projectName,enabled){
  const [loaded,setLoaded]=useState(null);
  const [attempt,setAttempt]=useState(0);
  const current=loaded?.projectName===projectName&&loaded.attempt===attempt?loaded:null;
  useEffect(()=>{
    if(!enabled)return;
    let cancelled=false;
    readLinks(projectName).then(
      links=>{if(!cancelled)setLoaded({projectName,attempt,links,status:'ready'});},
      ()=>{if(!cancelled)setLoaded({projectName,attempt,status:'error'});},
    );
    return ()=>{cancelled=true;};
  },[projectName,enabled,attempt]);

  async function connect(siteProcess,code){
    if(current?.status!=='ready')throw Error('기준 공종 연결을 다시 불러와 주세요.');
    const {error}=await supabase.from(table).insert({
      project_name:projectName,site_process:siteProcess,process_code:code,
    });
    if(error?.code==='23505'){
      const links=await readLinks(projectName);
      setLoaded(previous=>previous===current?{...previous,links}:previous);
      if(links.get(siteProcess)!==code)throw Error('다른 담당자가 먼저 기준 공종을 연결했습니다.');
      return;
    }
    if(error)throw Error('기준 공종을 연결하지 못했습니다. 다시 시도해 주세요.');
    setLoaded(previous=>previous?.projectName===projectName&&previous.attempt===attempt
      ?{...previous,links:new Map([...previous.links,[siteProcess,code]])}:previous);
  }

  return {links:current?.links??emptyLinks,status:current?.status??'loading',connect,retry:()=>setAttempt(value=>value+1)};
}
