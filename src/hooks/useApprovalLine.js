import {useEffect, useState} from 'react';
import {supabase} from '../supabaseClient';
import {loadApprovalLine, saveApprovalLine, editApprovalLine, validApprovalLine} from '../utils/approvalLine.js';

export default function useApprovalLine(project, type, preferred = [], enabled = true) {
  const [loaded, setLoaded] = useState(null);
  const [revision, setRevision] = useState(0);
  const preferredKey = JSON.stringify(preferred);
  const key = JSON.stringify([project,type,preferredKey,revision,enabled]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loadApprovalLine(supabase,project,type,JSON.parse(preferredKey)).then(result => {
      if (active) setLoaded({key,...result});
    }).catch(error => {
      if (active) setLoaded({key, failure:error.message || '결재자를 조회하지 못했습니다.'});
    });
    return () => { active = false; };
  }, [project,type,preferredKey,key,enabled]);

  const current = loaded?.key === key ? loaded : null;
  const {ids=[], preset=[], candidates=[], saving=false, failure, unavailable, source, notice} = current || {};
  const valid = validApprovalLine(ids,candidates);
  const usable = validApprovalLine(preset,candidates);
  const selected = [0,1,2].map(i => candidates.find(person => person.userId === ids[i]) || null);
  const patch = changes => setLoaded(old => old?.key === key ? {...old,...changes} : old);
  return {
    candidates, ids, preset, selected, valid, usable, saving, failure, unavailable, source, notice,
    gaps:current?.gaps || [],
    blockedNames:selected.filter(person => person?.canReceive === false).map(person => person.fullName),
    loading:enabled && !current, matches:usable && ids.join() === preset.join(),
    reload:() => setRevision(n => n+1),
    change(index,id) {
      if (!saving) patch({ids:editApprovalLine(ids,index,id), source:'manual',notice:''});
    },
    restore() {
      if (usable && !saving) patch({ids:preset, source:'preset',notice:''});
    },
    async persist(clear) {
      if (!current || failure || unavailable || saving || (!clear && !valid)) return;
      patch({saving:true,notice:''});
      try {
        const result = await saveApprovalLine(supabase,project,type,clear ? [] : ids,preset);
        patch({saving:false,preset:result,source:clear?'manual':'preset',
          notice:clear?'대표 결재선을 해제했습니다. 이번 문서의 선택은 유지됩니다.':'대표 결재선을 저장했습니다.'});
      } catch (error) {
        patch({saving:false,notice:error.message || '대표 결재선을 저장하지 못했습니다.'});
      }
    },
  };
}
