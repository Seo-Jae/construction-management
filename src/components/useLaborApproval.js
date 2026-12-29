import {useCallback, useEffect, useRef, useState} from 'react';
import {supabase} from '../supabaseClient';

export default function useLaborApproval(popup, project, month, revision) {
  const [result, setResult] = useState(null);
  const sequence = useRef(null);
  const key = JSON.stringify([project, month, revision]);
  const refresh = useCallback(async () => {
    if (!project || !month) return;
    const id = Symbol();
    sequence.current = id;
    try {
      const {data, error} = await supabase.rpc('labor_approval_state_v1', {
        p_project: project, p_month: month, p_revision: revision,
      });
      if (error || !data?.status) throw error || Error('결재 정보가 없습니다.');
      if (id === sequence.current) setResult({...data, key});
    } catch (error) {
      if (id === sequence.current) setResult({key, status: 'error', message: error.message});
    }
  }, [key, project, month, revision]);

  useEffect(() => {
    if (!month) return;
    const initial = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 30000);
    popup.addEventListener('focus', refresh);
    window.addEventListener('approval-workflow-changed', refresh);
    return () => {
      sequence.current = null;
      clearTimeout(initial);
      clearInterval(timer);
      popup.removeEventListener('focus', refresh);
      window.removeEventListener('approval-workflow-changed', refresh);
    };
  }, [popup, month, refresh]);
  return {approval: !month ? {status: 'draft'} :
    result?.key === key ? result : {status: 'loading'}, refresh};
}
