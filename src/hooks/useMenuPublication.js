import {useCallback, useEffect, useState} from 'react';
import {supabase} from '../supabaseClient';

const changedKey = 'erp-menu-publication-revision';

function parseSnapshot(data) {
  if (!Number.isInteger(data?.revision) || !data.role || !data.rules || typeof data.rules !== 'object') {
    throw Error('메뉴 설정을 확인할 수 없습니다.');
  }
  return data;
}

// Always verify the logged-in account on the server, including on a cold start.
// Cross-window events carry a revision hint only, never trusted settings.
export default function useMenuPublication(userId) {
  const [snapshot,setSnapshot] = useState(null);
  const [fault,setFault] = useState(null);
  const accept = useCallback(data => {
    setSnapshot(old => old?.userId === userId && (old.revision > data.revision ||
      (old.revision === data.revision && old.role === data.role)) ? old : {...data,userId});
    setFault(null);
  },[userId]);
  const refresh = useCallback(async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    try {
      const {data,error} = await supabase.rpc('get_menu_publication_v1').abortSignal(controller.signal);
      if (error) throw error;
      return parseSnapshot(data);
    } finally {
      window.clearTimeout(timer);
    }
  },[]);
  const reload = useCallback(async () => {
    try { accept(await refresh()); return true; }
    catch { setFault(userId); return false; }
  },[refresh,accept,userId]);
  useEffect(() => {
    if (!userId) return;
    let active = true, loading = false, queued = false;
    const check = async () => {
      if (!active) return;
      if (loading) { queued = true; return; }
      loading = true;
      try {
        const data = await refresh();
        if (active) accept(data);
      } catch {
        if (active) setFault(userId);
      } finally {
        loading = false;
        if (queued && active) { queued = false; check(); }
      }
    };
    const onFocus = () => { if (!document.hidden) check(); };
    const onStorage = event => { if (event.key === changedKey) check(); };
    check();
    const timer = window.setInterval(onFocus, 30000);
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onFocus);
    };
  },[userId,refresh,accept]);
  const save = useCallback(async (revision,changes,reason) => {
    const {data,error} = await supabase.rpc('admin_set_menu_publication_v1', {
      p_expected_revision: revision, p_changes:changes, p_reason:reason.trim(),
    });
    if (error) throw error;
    accept(parseSnapshot(data));
    try { window.localStorage.setItem(changedKey, String(data.revision)); } catch { /* polling still works */ }
    return data;
  },[accept]);
  const current = snapshot?.userId === userId ? snapshot : null;
  return {current, ready:Boolean(current), failed:fault === userId, reload, save};
}
