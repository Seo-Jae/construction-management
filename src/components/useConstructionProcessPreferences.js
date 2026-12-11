import {useEffect,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';

const TABLE='labor_workbook_construction_preferences';

function normalize(value){
  const list=items=>Array.isArray(items)?items.filter(item=>typeof item==='string'):[];
  return {activeProcess:typeof value?.activeProcess==='string'?value.activeProcess:'',
    hidden:list(value?.hidden),order:list(value?.order)};
}

function readLocal(popup,key){
  try{return JSON.parse(popup.localStorage.getItem(key));}catch{return null;}
}

function remember(popup,key,preferences){
  try{popup.localStorage.setItem(key,JSON.stringify(preferences));}
  catch{/* Settings can still be saved to the account. */}
}

async function readRemote(projectName,userId){
  const {data,error}=await supabase.from(TABLE).select('active_process,hidden_processes,process_order')
    .eq('user_id',userId).eq('project_name',projectName).maybeSingle();
  if(error)throw error;
  return data&&normalize({activeProcess:data.active_process,hidden:data.hidden_processes,order:data.process_order});
}

async function writeRemote(projectName,userId,preferences,ignoreDuplicates=false){
  const {error}=await supabase.from(TABLE).upsert({
    project_name:projectName,user_id:userId,
    active_process:preferences.activeProcess,hidden_processes:preferences.hidden,process_order:preferences.order,
  },{onConflict:'user_id,project_name',ignoreDuplicates});
  if(error)throw error;
}

export function useConstructionProcessPreferences(popup,projectName,userId){
  const legacyKey='labor-construction-processes:'+projectName;
  const cacheKey=userId?'labor-construction-account-processes:'+JSON.stringify([userId,projectName]):legacyKey;
  const [preferences,setPreferences]=useState(()=>normalize(readLocal(popup,cacheKey)));
  const [status,setStatus]=useState(userId?'loading':'ready');
  const [attempt,setAttempt]=useState(0);
  const current=useRef(preferences),queue=useRef(Promise.resolve());

  useEffect(()=>{
    if(!userId)return;
    let cancelled=false;
    setStatus('loading');

    async function load(){
      try{
        let remote=await readRemote(projectName,userId);
        if(cancelled)return;
        if(!remote){
          const previous=readLocal(popup,cacheKey)??readLocal(popup,legacyKey);
          if(previous){
            // The first device to migrate local settings must not replace an existing account row.
            await writeRemote(projectName,userId,normalize(previous),true);
            remote=await readRemote(projectName,userId);
          }
        }
        if(cancelled)return;
        const next=remote??normalize(null);
        current.current=next;
        setPreferences(next);
        if(remote)remember(popup,cacheKey,next);
        try{popup.localStorage.removeItem(legacyKey);}catch{/* The account row is already stored. */}
        setStatus('ready');
      }catch{
        if(!cancelled)setStatus('loadError');
      }
    }
    load();
    return ()=>{cancelled=true;};
  },[popup,projectName,userId,cacheKey,legacyKey,attempt]);

  function save(next){
    setStatus('saving');
    // A slower write from an earlier click cannot become the final setting.
    const request=queue.current.catch(()=>{}).then(()=>writeRemote(projectName,userId,next));
    queue.current=request;
    request.then(
      ()=>{if(queue.current===request)setStatus('ready');},
      ()=>{if(queue.current===request)setStatus('saveError');},
    );
  }
  function change(update){
    const next=normalize(update(current.current));
    current.current=next;
    setPreferences(next);
    remember(popup,cacheKey,next);
    if(userId)save(next);
  }
  function retry(){
    if(status==='saveError')save(current.current);
    else setAttempt(value=>value+1);
  }
  return {preferences,change,retry,status};
}
