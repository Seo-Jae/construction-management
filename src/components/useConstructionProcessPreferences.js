import {useEffect,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';

const TABLE='labor_workbook_construction_preferences';
const COLUMNS={activeProcess:'active_process',hidden:'hidden_processes',order:'process_order',buildings:'selected_buildings'};

function normalize(value){
  const list=items=>Array.isArray(items)?items.filter(item=>typeof item==='string'):[];
  return {activeProcess:typeof value?.activeProcess==='string'?value.activeProcess:'',
    hidden:list(value?.hidden),order:list(value?.order),buildings:list(value?.buildings)};
}

function changedColumns(previous,next){
  return Object.fromEntries(Object.entries(COLUMNS)
    .filter(([key])=>JSON.stringify(previous?.[key])!==JSON.stringify(next[key]))
    .map(([key,column])=>[column,next[key]]));
}

function readLocal(popup,key){
  try{return JSON.parse(popup.localStorage.getItem(key));}catch{return null;}
}

function remember(popup,key,preferences){
  try{popup.localStorage.setItem(key,JSON.stringify(preferences));}
  catch{/* Settings can still be saved to the account. */}
}

async function readRemote(projectName,userId){
  const {data,error}=await supabase.from(TABLE).select(Object.values(COLUMNS).join(','))
    .eq('user_id',userId).eq('project_name',projectName).maybeSingle();
  if(error)throw error;
  return data&&normalize(Object.fromEntries(Object.entries(COLUMNS).map(([key,column])=>[key,data[column]])));
}

async function writeRemote(projectName,userId,columns,ignoreDuplicates=false){
  const {error}=await supabase.from(TABLE).upsert({
    project_name:projectName,user_id:userId,...columns,
  },{onConflict:'user_id,project_name',ignoreDuplicates,defaultToNull:false});
  if(error)throw error;
}

export function useConstructionProcessPreferences(popup,projectName,userId){
  const legacyKey='labor-construction-processes:'+projectName;
  const cacheKey=userId?'labor-construction-account-processes:'+JSON.stringify([userId,projectName]):legacyKey;
  const [preferences,setPreferences]=useState(()=>normalize(readLocal(popup,cacheKey)));
  const [status,setStatus]=useState(userId?'loading':'ready');
  const [attempt,setAttempt]=useState(0);
  const current=useRef(preferences),queue=useRef(Promise.resolve());
  const pendingColumns=useRef({});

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
            await writeRemote(projectName,userId,changedColumns(null,normalize(previous)),true);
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

  function save(){
    setStatus('saving');
    const request=queue.current.catch(()=>{}).then(async()=>{
      const columns={...pendingColumns.current};
      if(!Object.keys(columns).length)return;
      await writeRemote(projectName,userId,columns);
      for(const [column,value] of Object.entries(columns)){
        // Preserve any newer change that arrived while this write was in progress.
        if(pendingColumns.current[column]===value)delete pendingColumns.current[column];
      }
    });
    queue.current=request;
    request.then(
      ()=>{if(queue.current===request)setStatus('ready');},
      ()=>{if(queue.current===request)setStatus('saveError');},
    );
  }
  function change(update){
    const previous=current.current;
    const next=normalize(update(previous));
    current.current=next;
    setPreferences(next);
    remember(popup,cacheKey,next);
    if(userId){
      Object.assign(pendingColumns.current,changedColumns(previous,next));
      if(Object.keys(pendingColumns.current).length)save();
    }
  }
  function retry(){
    if(status==='saveError')save();
    else setAttempt(value=>value+1);
  }
  return {preferences,change,retry,status};
}
