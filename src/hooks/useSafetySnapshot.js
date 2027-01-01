import {useCallback, useEffect, useRef, useState} from 'react';
import {supabase} from '../supabaseClient';
import {watchSafetyAssignments} from '../utils/safetyAssignments.js';

// The header, rail and active page are projections of the SAME authorized read.
// A runtime permission refresh is a backstop, never a second site list for this UI.
export default function useSafetySnapshot(userId, day, accessHint, setSite) {
  const [snapshot,setSnapshot]=useState(null);
  if(!userId && snapshot)setSnapshot(null);
  const [revision,bump]=useState(0);
  const sequence=useRef(0);
  const refresh=useCallback(()=>{
    sequence.current++;
    bump(n=>n+1);
  },[]);
  useEffect(()=>{
    if(!userId)return;
    const controller=new AbortController();
    const ticket=++sequence.current;
    const current=()=>!controller.signal.aborted && ticket===sequence.current;
    async function load(){
      try{
        const {data,error}=await supabase.rpc('get_safety_workspace',{p_day:day}).abortSignal(controller.signal);
        if(error || !Array.isArray(data?.sites))throw error;
        if(!current())return;
        setSite(selected=>data.sites.includes(selected)?selected:'');
        setSnapshot({userId,day,revision,data});
      }catch{
        // Do not leave a previously authorized roster visible on a failed read.
        if(current())setSnapshot({userId,day,revision,failed:true});
      }
    }
    load();
    return ()=>controller.abort();
  },[userId,day,accessHint,revision,setSite]);
  useEffect(()=>{
    if(userId)return watchSafetyAssignments(supabase,userId,refresh);
  },[userId,refresh]);
  const sameAccount=userId && snapshot?.userId===userId;
  const sameDay=sameAccount && snapshot.day===day;
  return {
    sites:sameAccount?snapshot.data?.sites||[]:[],
    data:sameDay?snapshot.data:null,
    failed:sameDay && snapshot.failed,
    loading:!sameDay || snapshot.revision!==revision,
    refresh
  };
}
